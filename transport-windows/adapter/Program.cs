using System.Buffers.Binary;
using System.Diagnostics;
using System.Security.Cryptography;
using System.Text.Json;
using System.Text.RegularExpressions;
using NAudio.CoreAudioApi;
using NAudio.Wave;

const int FrameBytes = 3840;
static void Status(object o) => Console.Error.WriteLine(JsonSerializer.Serialize(o));
if (args.SequenceEqual(new[]{"--self-test"})) { Tests.Run(); return 0; }
if (args.Length==3 && args[0]=="--preflight") {
    using var en = new MMDeviceEnumerator();
    using var c = Find(en, DataFlow.Capture,args[1]);
    using var r = Find(en, DataFlow.Render,args[2]);
    Console.WriteLine(JsonSerializer.Serialize(new { status="enumerated-only",capture=c.FriendlyName,render=r.FriendlyName,openedStreams=false }));
    return 0;
}
if(args.Length!=5 || args[0]!="--run" || args[1]!="--arm") { Status(new { @event="pcm-error",kind="Usage" });return 2; }
ArmGuard? guard=null;
Duplex? d=null;
string stage="arm";
try {
    guard=new ArmGuard(args[2],args[3],args[4]);guard.Check();
    d=new Duplex(guard);
    Console.CancelKeyPress += (_,e)=>{e.Cancel=true;d.Halt("operator interrupted");};
    using var en=new MMDeviceEnumerator();
    using var captureDevice=Find(en,DataFlow.Capture,guard.CaptureName);
    using var renderDevice=Find(en,DataFlow.Render,guard.RenderName);
    guard.Check();
    stage="capture-mix";Status(new { @event="pcm-stage",stage });
    WaveFormat cfmt;using(var ac=captureDevice.AudioClient)cfmt=ac.MixFormat;
    var cSample=Format.Kind(cfmt);
    stage="render-mix";Status(new { @event="pcm-stage",stage });
    WaveFormat rfmt;using(var ac=renderDevice.AudioClient)rfmt=ac.MixFormat;
    var rSample=Format.Kind(rfmt);
    guard.Check();
    stage="capture-construct";Status(new { @event="pcm-stage",stage });
    using var cap=new WasapiCapture(captureDevice,false,40);
    cap.ShareMode=AudioClientShareMode.Shared;cap.WaveFormat=cfmt;
    var collector=new CaptureFramer(cSample,d.ToParent,d.Stop);
    cap.DataAvailable+=(_,e)=>{try{if(!d.Stop.IsCancellationRequested && guard.TimeValid)collector.Accept(e.Buffer.AsSpan(0,e.BytesRecorded));else d.Halt("arm expired");}catch{d.Halt("capture frame error");}};
    cap.RecordingStopped+=(_,e)=>{if(!d.Stop.IsCancellationRequested)d.Halt(e.Exception is null?"capture stopped":"capture failed");};
    guard.Check();
    stage="render-construct";Status(new { @event="pcm-stage",stage });
    using var player=new WasapiOut(renderDevice,AudioClientShareMode.Shared,false,40);
    var provider=new NativeRenderProvider(rfmt,rSample,d.FromParent,d.Stop,()=>guard.TimeValid);
    player.PlaybackStopped+=(_,e)=>{if(!d.Stop.IsCancellationRequested)d.Halt(e.Exception is null?"render stopped":"render failed");};
    stage="render-initialize";Status(new { @event="pcm-stage",stage });
    player.Init(provider);
    guard.Check();
    // Reader may accept stdin immediately; stdout contains only complete captured PCM frames.
    d.Begin(Console.OpenStandardInput(),Console.OpenStandardOutput());
    bool capStarted=false,playStarted=false;
    try {
        guard.Check(); if(d.Stop.IsCancellationRequested)return 2;
        stage="capture-start";Status(new { @event="pcm-stage",stage });
        cap.StartRecording();capStarted=true;
        guard.Check();if(d.Stop.IsCancellationRequested)return 2;
        stage="render-start";Status(new { @event="pcm-stage",stage });
        player.Play();playStarted=true;
        guard.Check();if(d.Stop.IsCancellationRequested)return 2;
        d.ResetHeartbeat();
        Status(new { @event="pcm-running",frame_bytes=FrameBytes,rate=48000,channels=2 });
        while(!d.Stop.Token.WaitHandle.WaitOne(25)) {
            if(!guard.Valid())d.Halt("arm revoked/expired");
            else if(d.HeartbeatLost())d.Halt("IPC heartbeat lost");
            else if(cap.CaptureState!=CaptureState.Capturing || player.PlaybackState!=PlaybackState.Playing)d.Halt("audio endpoint stopped");
        }
    } finally {
        d.Halt("stopped");
        // Stop after invalidating provider and callback, so no queued audio is drained.
        if(playStarted)try{player.Stop();}catch{}
        if(capStarted)try{cap.StopRecording();}catch{}
        d.FromParent.Clear();d.ToParent.Clear();
        Status(new { @event="pcm-stopped",reason=d.Reason,input_frames=d.Received,output_frames=d.Sent,input_drops=d.FromParent.Drops,output_drops=d.ToParent.Drops });
    }
    return 0;
} catch(Exception e) {
    d?.Halt("runtime failure");
    Status(new { @event="pcm-error",kind=e.GetType().Name,stage,hresult=$"0x{e.HResult:X8}" });return 2;
}
static MMDevice Find(MMDeviceEnumerator e,DataFlow flow,string name) {
    var ds=e.EnumerateAudioEndPoints(flow,DeviceState.Active).ToArray();
    var found=ds.Where(x=>x.FriendlyName==name && x.DataFlow==flow && x.State==DeviceState.Active).ToArray();
    foreach(var x in ds)if(!found.Contains(x))x.Dispose();
    if(found.Length!=1){foreach(var x in found)x.Dispose();throw new InvalidOperationException("Exact endpoint not unique");}
    return found[0];
}
sealed class ArmGuard {
    readonly string path;readonly byte[] initial;readonly double expiry;readonly long deadline;bool expired;
    public string CaptureName{get;} public string RenderName{get;}
    public ArmGuard(string p,string nonce,string hash) {
        path=p;
        if(!Regex.IsMatch(nonce,@"\A[A-Za-z0-9_-]{16,128}\z"))throw new InvalidOperationException("Invalid arm token");
        initial=Read(p);if(!Regex.IsMatch(hash,@"\A[0-9a-f]{64}\z")||!CryptographicOperations.FixedTimeEquals(Convert.FromHexString(hash),SHA256.HashData(initial)))throw new InvalidOperationException("Arm hash mismatch");
        double now=Now();expiry=Validate(initial,nonce,now);deadline=Stopwatch.GetTimestamp()+(long)((expiry-now)*Stopwatch.Frequency);
        using var doc=JsonDocument.Parse(initial);var routes=doc.RootElement.GetProperty("routes");
        CaptureName=routes.GetProperty("botIn").GetString()!;RenderName=routes.GetProperty("botOut").GetString()!;
    }
    static double Now()=>DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()/1000.0;
    static byte[] Read(string p) {
        if((File.GetAttributes(p)&FileAttributes.ReparsePoint)!=0)throw new IOException("Arm reparse point rejected");
        using var fs=new FileStream(p,FileMode.Open,FileAccess.Read,FileShare.ReadWrite|FileShare.Delete);
        if(fs.Length>4096)throw new IOException("Arm too large");
        byte[] buf=new byte[4097];int n=0,k;
        while(n<buf.Length && (k=fs.Read(buf,n,buf.Length-n))>0)n+=k;
        if(n>4096)throw new IOException("Arm too large");
        return buf.AsSpan(0,n).ToArray();
    }
    public static double Validate(byte[] bytes,string nonce,double now) {
        using var doc=JsonDocument.Parse(bytes);var root=doc.RootElement;
        double exp=root.GetProperty("expires_at_unix").GetDouble(),issued=root.GetProperty("issued_at_unix").GetDouble();
        var r=root.GetProperty("routes");var names=new[]{"dotIn","dotOut","botIn","botOut"}.Select(k=>r.GetProperty(k).GetString()??"").ToArray();
        if(root.GetProperty("mode").GetString()!="private-owner-v1"||!r.GetProperty("verified").GetBoolean()||names.Distinct(StringComparer.OrdinalIgnoreCase).Count()!=4||names.Any(n=>n.Length==0||n.Length>180||n.Trim()!=n||Regex.IsMatch(n,@"default|desktop|system mixer|loopback|[\x00-\x1f]",RegexOptions.IgnoreCase))||!double.IsFinite(issued)||issued>now||exp-issued>115.0||exp<=issued)throw new InvalidOperationException("Arm route/expiry invalid");
        if(root.GetProperty("nonce").GetString()!=nonce||root.GetProperty("source").GetString()!="owner-local-control"||!root.GetProperty("consent").GetBoolean()||!root.GetProperty("callReady").GetBoolean()||!double.IsFinite(exp)||exp<=now||exp>now+115.0)
            throw new InvalidOperationException("Arm invalid");
        return exp;
    }
    public bool TimeValid {get{if(Now()>=expiry||Stopwatch.GetTimestamp()>=deadline)Volatile.Write(ref expired,true);return !Volatile.Read(ref expired);}}
    public bool Valid(){try{return TimeValid && Read(path).AsSpan().SequenceEqual(initial);}catch{return false;}}
    public void Check(){if(!Valid())throw new InvalidOperationException("Arm revoked");}
}
enum NativeSample { Float32,Pcm32 }
static class Format {
    static readonly Guid FloatGuid=new("00000003-0000-0010-8000-00aa00389b71"),PcmGuid=new("00000001-0000-0010-8000-00aa00389b71");
    public static NativeSample Kind(WaveFormat f) {
        if(f.SampleRate!=48000||f.Channels!=2||f.BitsPerSample!=32||f.BlockAlign!=8)throw new InvalidOperationException("Native format must be 48k stereo 32-bit");
        if(f.Encoding==WaveFormatEncoding.IeeeFloat||f is WaveFormatExtensible x&&x.SubFormat==FloatGuid)return NativeSample.Float32;
        if(f.Encoding==WaveFormatEncoding.Pcm||f is WaveFormatExtensible y&&y.SubFormat==PcmGuid)return NativeSample.Pcm32;
        throw new InvalidOperationException("Unsupported native sample type");
    }
    public static short ToShort(ReadOnlySpan<byte> s,NativeSample kind) {
        int n=BinaryPrimitives.ReadInt32LittleEndian(s);
        if(kind==NativeSample.Pcm32)return(short)(n>>16);
        float f=BitConverter.Int32BitsToSingle(n);
        if(!float.IsFinite(f))return 0;
        return(short)Math.Clamp((int)Math.Round(Math.Clamp(f,-1f,1f)*32768),short.MinValue,short.MaxValue);
    }
    public static void ToNative(short sample,Span<byte> dst,NativeSample kind) =>
        BinaryPrimitives.WriteInt32LittleEndian(dst,kind==NativeSample.Pcm32?(sample<<16):BitConverter.SingleToInt32Bits(sample/32768f));
}
sealed class FrameQueue {
    const int Capacity=6,Bytes=3840;readonly Queue<byte[]> q=new();readonly object sync=new();long drops;
    public long Drops=>Interlocked.Read(ref drops);
    public void Put(byte[] f){if(f.Length!=Bytes)throw new InvalidOperationException("Frame shape");lock(sync){if(q.Count==Capacity){q.Dequeue();Interlocked.Increment(ref drops);}q.Enqueue(f);}}
    public byte[]? Take(){lock(sync)return q.Count==0?null:q.Dequeue();}
    public void Clear(){lock(sync)q.Clear();}
}
sealed class CaptureFramer(NativeSample kind,FrameQueue queue,CancellationTokenSource stop) {
    byte[] frame=new byte[3840];int off;
    public void Accept(ReadOnlySpan<byte> source){
        if(source.Length%8!=0)throw new InvalidOperationException("Unaligned capture packet");
        for(int i=0;i<source.Length && !stop.IsCancellationRequested;i+=4){
            BinaryPrimitives.WriteInt16LittleEndian(frame.AsSpan(off,2),Format.ToShort(source.Slice(i,4),kind));off+=2;
            if(off==frame.Length){queue.Put(frame);frame=new byte[3840];off=0;}
        }
    }
}
sealed class NativeRenderProvider(WaveFormat format,NativeSample kind,FrameQueue queue,CancellationTokenSource stop,Func<bool> timeValid) : IWaveProvider {
    static readonly byte[] SilenceFrame=new byte[3840]; byte[]? frame;int off;
    public WaveFormat WaveFormat=>format;
    public int Read(byte[] buffer,int offset,int count){
        if(stop.IsCancellationRequested||!timeValid())return 0;
        if(count%4!=0)throw new InvalidOperationException("Unaligned render packet");
        for(int i=0;i<count;i+=4){
            if(stop.IsCancellationRequested||!timeValid()){Array.Clear(buffer,offset+i,count-i);return count;}
            if(frame==null||off==frame.Length){frame=queue.Take()??SilenceFrame;off=0;}
            short s=BinaryPrimitives.ReadInt16LittleEndian(frame.AsSpan(off,2));off+=2;
            Format.ToNative(s,buffer.AsSpan(offset+i,4),kind);
        }
        return count;
    }
}
sealed class Duplex(ArmGuard guard) {
    readonly CancellationTokenSource stop=new();public CancellationTokenSource Stop=>stop;
    public FrameQueue FromParent{get;}=new();public FrameQueue ToParent{get;}=new();
    long received,sent,inTicks,outTicks;string reason="stopped";readonly object sync=new();
    public long Received=>Interlocked.Read(ref received);public long Sent=>Interlocked.Read(ref sent);public string Reason=>reason;
    public void Halt(string why){lock(sync){if(!stop.IsCancellationRequested){reason=why;stop.Cancel();}}}
    public void ResetHeartbeat(){long n=Stopwatch.GetTimestamp();Interlocked.Exchange(ref inTicks,n);Interlocked.Exchange(ref outTicks,n);}
    public bool HeartbeatLost(){long n=Stopwatch.GetTimestamp();return (n-Interlocked.Read(ref inTicks))/(double)Stopwatch.Frequency>2.0||(n-Interlocked.Read(ref outTicks))/(double)Stopwatch.Frequency>2.0;}
    public static byte[]? ReadFrame(Stream s){
        byte[] f=new byte[3840];int i=0;
        while(i<f.Length){int n=s.Read(f,i,f.Length-i);if(n==0){if(i!=0)throw new EndOfStreamException();return null;}i+=n;}
        return f;
    }
    public void Begin(Stream input,Stream output){
        ResetHeartbeat();
        new Thread(()=>{try{while(!stop.IsCancellationRequested){var f=ReadFrame(input);if(f==null){Halt("stdin EOF");return;}if(stop.IsCancellationRequested||!guard.TimeValid)return;FromParent.Put(f);Interlocked.Increment(ref received);Interlocked.Exchange(ref inTicks,Stopwatch.GetTimestamp());}}catch{Halt("stdin failed/truncated");}}){IsBackground=true}.Start();
        new Thread(()=>{try{while(!stop.IsCancellationRequested){var f=ToParent.Take();if(f==null){stop.Token.WaitHandle.WaitOne(3);continue;}if(stop.IsCancellationRequested||!guard.TimeValid)return;output.Write(f);output.Flush();Interlocked.Increment(ref sent);Interlocked.Exchange(ref outTicks,Stopwatch.GetTimestamp());}}catch{Halt("stdout closed");}}){IsBackground=true}.Start();
    }
}
static class Tests {
    static void Assert(bool p,string message){if(!p)throw new Exception(message);}
    public static void Run(){
        foreach(var k in new[]{NativeSample.Float32,NativeSample.Pcm32})foreach(short v in new short[]{-32768,-123,0,123,32767}){byte[] b=new byte[4];Format.ToNative(v,b,k);Assert(Format.ToShort(b,k)==v,"roundtrip");}
        var q=new FrameQueue();for(int i=0;i<10;i++){var f=new byte[3840];f[0]=(byte)i;q.Put(f);}Assert(q.Drops==4&&q.Take()![0]==4,"bounded drop");
        byte[] raw=new byte[7680];for(int i=0;i<raw.Length;i+=4)Format.ToNative(1234,raw.AsSpan(i,4),NativeSample.Float32);
        using var stop=new CancellationTokenSource();var cq=new FrameQueue();var framer=new CaptureFramer(NativeSample.Float32,cq,stop);
        framer.Accept(raw.AsSpan(0,1000));framer.Accept(raw.AsSpan(1000));var pcm=cq.Take();Assert(pcm?.Length==3840&&BinaryPrimitives.ReadInt16LittleEndian(pcm)==1234,"capture framer");
        var rq=new FrameQueue();rq.Put(pcm!);var r=new NativeRenderProvider(WaveFormat.CreateIeeeFloatWaveFormat(48000,2),NativeSample.Float32,rq,stop,()=>true);
        byte[] dst=new byte[7680];Assert(r.Read(dst,0,dst.Length)==dst.Length&&Format.ToShort(dst,NativeSample.Float32)==1234,"render framing");var emptyQ=new FrameQueue();var rr=new NativeRenderProvider(WaveFormat.CreateIeeeFloatWaveFormat(48000,2),NativeSample.Float32,emptyQ,stop,()=>true);byte[] tiny=new byte[8];rr.Read(tiny,0,8);emptyQ.Put(pcm!);byte[] tail=new byte[7672];rr.Read(tail,0,tail.Length);Assert(tail.All(x=>x==0),"silence occupies entire frame");rr.Read(tiny,0,8);Assert(Format.ToShort(tiny,NativeSample.Float32)==1234,"next frame starts aligned");stop.Cancel();Assert(r.Read(dst,0,dst.Length)==0,"revoked render");
        using var s=new MemoryStream(new byte[3840]);Assert(Duplex.ReadFrame(s)?.Length==3840&&Duplex.ReadFrame(s)==null,"read EOF");
        bool bad=false;try{Duplex.ReadFrame(new MemoryStream(new byte[3]));}catch(EndOfStreamException){bad=true;}Assert(bad,"truncated EOF");
        var arm=JsonSerializer.SerializeToUtf8Bytes(new{nonce="n",mode="private-owner-v1",source="owner-local-control",consent=true,callReady=true,issued_at_unix=90.0,expires_at_unix=110.0,routes=new{verified=true,dotIn="Input A",dotOut="Output B",botIn="Input C",botOut="Output D"}});Assert(ArmGuard.Validate(arm,"n",100)==110.0,"arm");
        bad=false;try{ArmGuard.Validate(arm,"n",111);}catch{bad=true;}Assert(bad,"expired arm");
        Console.WriteLine("8 offline assertions/groups passed; no endpoints opened");
    }
}

