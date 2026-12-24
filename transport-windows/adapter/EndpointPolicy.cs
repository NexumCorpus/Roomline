using System.Runtime.InteropServices;
using System.Text.Json;
using System.Text.RegularExpressions;
using NAudio.CoreAudioApi;
using NAudio.Wave;

// Metadata only: no Initialize, StartRecording, Play, capture or render opens.
internal record EndpointFact(string id,string name,string flow,bool active,string[] defaultRoles,bool mixReadable,int sampleRate,int channels,int bits,string sampleKind);
internal record RouteIssue(string route,string code);
internal record RouteBinding(string route,string id,string name,string flow);
internal static class EndpointPolicy {
    static readonly (string route,string flow)[] roles={("dotIn","Capture"),("dotOut","Render"),("botIn","Capture"),("botOut","Render")};
    static readonly string[] roleNames={"Console","Multimedia","Communications"};
    public static RouteBinding[] Parse(JsonElement root){
        var names=root.GetProperty("routes");var ids=root.GetProperty("endpointIds");
        var bindings=roles.Select(r=>new RouteBinding(r.route,ids.GetProperty(r.route).GetString()??"",names.GetProperty(r.route).GetString()??"",r.flow)).ToArray();
        if(bindings.Select(x=>x.id).Distinct(StringComparer.OrdinalIgnoreCase).Count()!=4||bindings.Select(x=>x.name).Distinct(StringComparer.OrdinalIgnoreCase).Count()!=4)throw new InvalidOperationException("Duplicate endpoint");
        foreach(var b in bindings)if(!Regex.IsMatch(b.id,@"\A\{0\.0\.[01]\.00000000\}\.[{][0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}[}]\z")||!b.id.StartsWith(b.flow=="Capture"?"{0.0.1.":"{0.0.0.",StringComparison.Ordinal)||b.name.Trim()!=b.name||b.name.Length==0||b.name.Length>180||Regex.IsMatch(b.name,@"default|desktop|system mixer|loopback|[\x00-\x1f]",RegexOptions.IgnoreCase))throw new InvalidOperationException("Endpoint shape");
        return bindings;
    }
    public static RouteIssue[] Assess(RouteBinding[] bindings,EndpointFact[] facts,bool requireMix=true){
        var errors=new List<RouteIssue>();
        foreach(var b in bindings){
            var id=facts.Where(f=>string.Equals(f.id,b.id,StringComparison.OrdinalIgnoreCase)).ToArray();
            if(id.Length!=1){errors.Add(new(b.route,"endpoint-missing-or-ambiguous"));continue;}
            var f=id[0];
            if(!f.active)errors.Add(new(b.route,"endpoint-not-active"));
            if(f.flow!=b.flow)errors.Add(new(b.route,"wrong-data-flow"));
            if(f.name!=b.name)errors.Add(new(b.route,"name-changed"));
            if(facts.Count(x=>x.active&&x.flow==b.flow&&x.name==b.name)!=1)errors.Add(new(b.route,"friendly-name-ambiguous"));
            if(f.defaultRoles.Length>0)errors.Add(new(b.route,"windows-default-role"));
            if(requireMix&&b.route.StartsWith("bot")&&(!f.mixReadable||f.sampleRate!=48000||f.channels!=2||f.bits!=32||!(f.sampleKind=="Float32"||f.sampleKind=="Pcm32")))errors.Add(new(b.route,"unsupported-bridge-mix"));
        }
        return errors.ToArray();
    }
    static Dictionary<string,List<string>> Defaults(MMDeviceEnumerator en){
        var defaults=new Dictionary<string,List<string>>(StringComparer.OrdinalIgnoreCase);
        foreach(var flow in new[]{DataFlow.Capture,DataFlow.Render})foreach(var role in new[]{Role.Console,Role.Multimedia,Role.Communications}){
            try{
                using var dev=en.GetDefaultAudioEndpoint(flow,role);
                if(!defaults.TryGetValue(dev.ID,out var lst)){lst=new();defaults[dev.ID]=lst;}
                lst.Add(role.ToString());
            }catch(COMException e) when(e.HResult==unchecked((int)0x80070490)) { /* no default endpoint for this role */ }
        }
        return defaults;
    }
    public static EndpointFact[] Inventory(MMDeviceEnumerator en,bool mix){
        var defaults=Defaults(en);var facts=new List<EndpointFact>();
        foreach(var flow in new[]{DataFlow.Capture,DataFlow.Render}){
            var ds=en.EnumerateAudioEndPoints(flow,DeviceState.Active).ToArray();
            foreach(var dev in ds){
                using(dev){
                    int sampleRate=0,channels=0,bits=0;string kind="unknown";bool readable=false;
                    if(mix){try{using var ac=dev.AudioClient;var f=ac.MixFormat;sampleRate=f.SampleRate;channels=f.Channels;bits=f.BitsPerSample;readable=true;try{kind=Format.Kind(f).ToString();}catch{kind="unsupported";}}catch{}}
                    facts.Add(new(dev.ID,dev.FriendlyName,flow.ToString(),dev.State==DeviceState.Active,defaults.TryGetValue(dev.ID,out var roles)?roles.ToArray():Array.Empty<string>(),readable,sampleRate,channels,bits,kind));
                }
            }
        }
        return facts.ToArray();
    }
    public static bool LiveValid(MMDeviceEnumerator en,RouteBinding[] bindings,bool mix=false) {
        try{return Assess(bindings,Inventory(en,mix),mix).Length==0;}catch{return false;}
    }
    public static MMDevice OpenIdentity(MMDeviceEnumerator en,RouteBinding binding){
        var dev=en.GetDevice(binding.id);
        if(dev.FriendlyName!=binding.name||dev.DataFlow.ToString()!=binding.flow||dev.State!=DeviceState.Active){dev.Dispose();throw new InvalidOperationException("Endpoint changed");}
        return dev;
    }
    public static void SelfTest(){
        string id(string role,int n)=>"{0.0."+role+".00000000}.{00000000-0000-0000-0000-"+n.ToString("D12")+"}";
        var b=new[]{new RouteBinding("dotIn",id("1",1),"A","Capture"),new RouteBinding("dotOut",id("0",2),"B","Render"),new RouteBinding("botIn",id("1",3),"C","Capture"),new RouteBinding("botOut",id("0",4),"D","Render")};
        var facts=b.Select(x=>new EndpointFact(x.id,x.name,x.flow,true,Array.Empty<string>(),true,48000,2,32,"Float32")).ToArray();
        void Assert(bool p,string h){if(!p)throw new Exception(h);}
        Assert(Assess(b,facts).Length==0,"endpoint pass");
        Assert(Assess(b,facts.Skip(1).ToArray()).Any(x=>x.code=="endpoint-missing-or-ambiguous"),"missing");
        Assert(Assess(b,[..facts.Take(3),facts[3] with {defaultRoles=["Communications"]}]).Any(x=>x.code=="windows-default-role"),"default role");
        Assert(Assess(b,[..facts.Take(3),facts[3] with {name="Other"}]).Any(x=>x.code=="name-changed"),"name changed");
        Assert(Assess(b,[..facts.Take(3),facts[3] with {flow="Capture"}]).Any(x=>x.code=="wrong-data-flow"),"wrong flow");
        Assert(Assess(b,[..facts.Take(3),facts[3] with {sampleRate=44100}]).Any(x=>x.code=="unsupported-bridge-mix"),"wrong mix");
        Assert(Assess(b,[..facts,new EndpointFact(id("1",5),"C","Capture",true,[],true,48000,2,32,"Float32")]).Any(x=>x.code=="friendly-name-ambiguous"),"duplicate friendly");
        Assert(Assess(b,[..facts.Take(3),facts[3] with {active=false}]).Any(x=>x.code=="endpoint-not-active"),"inactive");
        Console.WriteLine("8 synthetic endpoint-policy checks passed; no endpoints touched");
    }
}
