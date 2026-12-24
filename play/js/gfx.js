// 렌더링 공용부: 전역 유니폼, 공용 GLSL, 절차적 텍스처, 하늘
import * as THREE from 'three';
import { NS, NT, TR, CELL, LEN } from './river.js';
import { noise3, rng } from './util.js';

export const U = { // 모든 재질이 공유하는 유니폼
  uT: { value: 0 }, uWT: { value: 0 }, uSun: { value: new THREE.Vector3(0, 1, 0) }, uSunC: { value: new THREE.Color() },
  uAmbU: { value: new THREE.Color() }, uAmbD: { value: new THREE.Color() }, uFogC: { value: new THREE.Color() }, uFogS: { value: new THREE.Color() },
  uFogD: { value: 0.0007 }, uMist: { value: 0.0042 }, uRivY: { value: 0 }, uRivG: { value: new THREE.Vector3() },
  uSM: { value: null }, uSMat: { value: [new THREE.Matrix4(), new THREE.Matrix4(), new THREE.Matrix4()] }, uSR: { value: new THREE.Vector3(1, 1, 1) }, uSC: { value: [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()] },
  uPano: { value: null }, uR1: { value: null }, uRA: { value: null }, uRB: { value: null },
  uRock: { value: null }, uGnd: { value: null }, uPeb: { value: null }, uWat: { value: null }, uFoam: { value: null },
  uBill: { value: new THREE.Vector3(0, 0, 1) }, uCamP: { value: new THREE.Vector3() }, uShadowPass: { value: 0 },
};

export const PRESETS = {
  gold: { name: '황금빛 아침', el: 27, az: -30, sun: [5.6, 4.15, 2.75], zen: [.075, .20, .50], mid: [.30, .52, .80], hor: [1.0, .86, .68], glow: [1.0, .62, .30], amb: [.50, .66, .92], ambD: [.30, .29, .20], fog: [.55, .64, .74], fogS: [1.25, .86, .50], exp: 1.0, cloud: .50 },
  noon: { name: '맑은 한낮', el: 56, az: -48, sun: [5.6, 5.1, 4.3], zen: [.05, .20, .58], mid: [.22, .50, .90], hor: [.72, .86, .98], glow: [.7, .65, .5], amb: [.55, .78, 1.1], ambD: [.30, .32, .24], fog: [.52, .68, .84], fogS: [.8, .78, .7], exp: .92, cloud: .44 },
  dusk: { name: '붉은 노을', el: 13, az: -20, sun: [6.3, 3.35, 1.7], zen: [.06, .10, .34], mid: [.30, .30, .56], hor: [1.15, .60, .40], glow: [1.3, .52, .20], amb: [.42, .52, .95], ambD: [.22, .21, .24], fog: [.36, .38, .56], fogS: [1.35, .62, .32], exp: 1.16, cloud: .54 },
};

export const COMMON = /* glsl */`
precision highp float; precision highp sampler2DShadow; precision highp sampler3D;
uniform float uT,uWT,uFogD,uMist,uRivY; uniform vec3 uSun,uSunC,uAmbU,uAmbD,uFogC,uFogS,uRivG,uCamP;
uniform sampler2DShadow uSM; uniform mat4 uSMat[3]; uniform vec3 uSC[3]; uniform vec3 uSR;
uniform sampler2D uPano;
#define PI 3.14159265
#define sat(x) clamp(x,0.,1.)
float hash12(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
float ign(vec2 p){return fract(52.9829189*fract(dot(p,vec2(.06711056,.00583715))));}
float hash13(vec3 p){p=fract(p*.1031);p+=dot(p,p.zyx+31.32);return fract((p.x+p.y)*p.z);}
float vn(vec3 p){vec3 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(mix(hash13(i),hash13(i+vec3(1,0,0)),f.x),mix(hash13(i+vec3(0,1,0)),hash13(i+vec3(1,1,0)),f.x),f.y),mix(mix(hash13(i+vec3(0,0,1)),hash13(i+vec3(1,0,1)),f.x),mix(hash13(i+vec3(0,1,1)),hash13(i+vec3(1,1,1)),f.x),f.y),f.z);}
vec2 panoUV(vec3 d){return vec2(atan(d.x,-d.z)/(2.*PI)+.5,sat(asin(clamp(d.y,-1.,1.))/(PI*.5)*.8+.2));}
vec3 sky(vec3 d,float lod){vec2 u=panoUV(d);return textureLod(uPano,u,lod).rgb;}
int casc(vec3 p){for(int i=0;i<3;i++){vec3 q=p-uSC[i];if(dot(q,q)<uSR[i]*uSR[i]*.9)return i;}return 3;}
float shRaw(vec3 p,int c){vec4 q=uSMat[c]*vec4(p,1.);return texture(uSM,q.xyz);}
float shadow1(vec3 p){int c=casc(p);return c>2?1.:shRaw(p,c);}
const vec2 PD[8]=vec2[8](vec2(-.33,-.94),vec2(.94,-.29),vec2(-.81,.25),vec2(.35,.88),vec2(-.14,.42),vec2(.42,-.42),vec2(-.6,-.35),vec2(.11,-.1));
float shadow(vec3 p,vec3 n,vec2 fc){
  int c=casc(p);if(c>2)return 1.;
  float e=c==0?.03:c==1?.10:.38;p+=n*e*1.6+uSun*e*.5;
  vec4 q=uSMat[c]*vec4(p,1.);float a=ign(fc)*6.283,s=0.;mat2 R=mat2(cos(a),sin(a),-sin(a),cos(a));float w=(c==0?2.2:c==1?1.7:1.3)/4096.;
  for(int i=0;i<8;i++)s+=texture(uSM,vec3(q.xy+R*PD[i]*w,q.z));
  return s/8.;}
float hg(float c,float g){float k=1.+g*g-2.*g*c;return (1.-g*g)/(4.*PI*k*sqrt(k));}
vec3 fogCol(vec3 rd){float c=dot(rd,uSun);return mix(uFogC,uFogS,sat(.12+.88*pow(sat(c*.5+.5),5.)))*(1.+.5*pow(sat(c),16.));}
vec3 fog(vec3 col,vec3 p){
  vec3 d=p-uCamP;float L=length(d);vec3 rd=d/max(L,1e-3);
  float base=uRivY+dot(p-uRivG,vec3(0,0,1))*.034; // 강이 내려가는 기울기를 따라 안개도 내려간다
  float hy=max(0.,mix(uCamP.y-uRivY,p.y-base,.6));
  float od=L*uFogD*.55+L*uMist*exp(-hy/16.)*.55;
  float k=1.-exp(-od);return mix(col,fogCol(rd),k);}
vec3 ambient(vec3 n,float vis){vec3 a=mix(uAmbD,uAmbU,n.y*.5+.5)*vis;return a+uSunC*vec3(.040,.031,.020)*(1.-vis*.55);}
float D_ggx(float nh,float r){float a=r*r;a*=a;float d=nh*nh*(a-1.)+1.;return a/(PI*d*d);}
vec3 lit(vec3 alb,vec3 n,vec3 v,float rough,float spec,float vis,float sh){
  float nl=sat(dot(n,uSun));vec3 h=normalize(v+uSun);float nh=sat(dot(n,h)),vh=sat(dot(v,h));
  vec3 c=alb*(uSunC*nl*sh/PI*1.55+ambient(n,vis));
  float F=.04+.96*pow(1.-vh,5.);c+=uSunC*sh*nl*D_ggx(nh,rough)*F*.25*spec;
  float fr=pow(1.-sat(dot(n,v)),5.);c+=spec*(.03+fr*.5)*(1.-rough)*ambient(reflect(-v,n),vis)*1.2;
  return c;}
`;
export const RIVER = /* glsl */`
uniform sampler2D uR1,uRA,uRB;
vec4 r1(float s,int row){float f=clamp(s*2.,0.,${(LEN * 2).toFixed(1)}-1.01);int i=int(f);return mix(texelFetch(uR1,ivec2(i,row),0),texelFetch(uR1,ivec2(i+1,row),0),f-float(i));}
vec2 stUV(vec2 st){return vec2(st.x/${(CELL * NS).toFixed(1)}+.5/${NS}.,(st.y+${TR.toFixed(1)})/${(TR * 2).toFixed(1)});}
vec4 rA(vec2 st){return texture(uRA,stUV(st));}
vec4 rB(vec2 st){return texture(uRB,stUV(st));}
float chop(vec2 p,float g){float T=uWT;return g*(.105*sin(.62*p.x+.35*p.y-2.6*T)+.085*sin(.41*p.x-.72*p.y-2.1*T+1.3)+.060*sin(1.13*p.x+.80*p.y-4.1*T+4.0)+.045*sin(-.33*p.x+1.27*p.y-2.9*T+2.2));}
vec2 chopG(vec2 p,float g){float T=uWT;return g*(.105*cos(.62*p.x+.35*p.y-2.6*T)*vec2(.62,.35)+.085*cos(.41*p.x-.72*p.y-2.1*T+1.3)*vec2(.41,-.72)+.060*cos(1.13*p.x+.80*p.y-4.1*T+4.0)*vec2(1.13,.80)+.045*cos(-.33*p.x+1.27*p.y-2.9*T+2.2)*vec2(-.33,1.27));}
`;

export function mat(o) { // 공용 유니폼이 연결된 ShaderMaterial
  const m = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3, uniforms: { ...U, ...(o.uniforms || {}) },
    vertexShader: COMMON + (o.river ? RIVER : '') + (o.head || '') + o.vs, fragmentShader: COMMON + (o.river ? RIVER : '') + (o.head || '') + 'layout(location=0) out vec4 O;\n' + o.fs,
    side: o.side ?? THREE.FrontSide, transparent: !!o.transparent, depthWrite: o.depthWrite ?? true, depthTest: o.depthTest ?? true, defines: o.defines || {},
  });
  if (o.a2c) m.alphaToCoverage = true;
  if (o.blend === 'premul') { m.blending = THREE.CustomBlending; m.blendSrc = THREE.OneFactor; m.blendDst = THREE.OneMinusSrcAlphaFactor; m.blendSrcAlpha = THREE.ZeroFactor; m.blendDstAlpha = THREE.OneFactor; m.transparent = true; }
  return m;
}
export const VS_FULL = 'out vec2 vU;void main(){vU=position.xy*.5+.5;gl_Position=vec4(position.xy,0.,1.);}';
const fsGeo = new THREE.BufferGeometry(); fsGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
const fsCam = new THREE.Camera(), fsMesh = new THREE.Mesh(fsGeo); fsMesh.frustumCulled = false; const fsScene = new THREE.Scene(); fsScene.add(fsMesh);
export function full(r, m, target) { fsMesh.material = m; r.setRenderTarget(target); r.render(fsScene, fsCam); }

// ---------- 절차적 텍스처 ----------
const TILE = /* glsl */`
uniform float uP; in vec2 vU;
vec2 h2(vec2 p,float P){p=mod(p,P);return fract(sin(vec2(dot(p,vec2(127.1,311.7)),dot(p,vec2(269.5,183.3))))*43758.5453);}
float gn(vec2 p,float P){vec2 i=floor(p),f=fract(p),u=f*f*f*(f*(f*6.-15.)+10.);
 #define g(o) dot(normalize(h2(i+o,P)-.5+1e-4),f-o)
 return mix(mix(g(vec2(0,0)),g(vec2(1,0)),u.x),mix(g(vec2(0,1)),g(vec2(1,1)),u.x),u.y)*1.4;}
float tf(vec2 u,float P,int o){float a=.5,s=0.;for(int i=0;i<o;i++){s+=a*gn(u*P,P);u+=.137;P*=2.;a*=.5;}return s;}
vec3 wor(vec2 u,float P){vec2 p=u*P,i=floor(p),f=fract(p);float a=9.,b=9.,id=0.;for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){vec2 o=vec2(x,y),q=h2(i+o,P),d=o+.1+.8*q-f;float r=dot(d,d);if(r<a){b=a;a=r;id=q.x;}else if(r<b)b=r;}return vec3(sqrt(a),sqrt(b),id);}
`;
const TEX = {
  rock: `float H(vec2 u){vec2 w=vec2(tf(u,3.,4),tf(u+.4,3.,4))*.055;vec2 q=u+w;
    float st=sin((q.y*9.+tf(u,2.,3)*1.2)*6.283)*.5+.5;st=smoothstep(.12,.8,st);
    vec3 a=wor(q*vec2(1,1),7.),b=wor(q+.3,17.);
    float cr=smoothstep(.0,.10,a.y-a.x),cf=smoothstep(0.,.10,b.y-b.x);
    return st*.22+cr*.13+a.z*.28+cf*.09+b.z*.17+tf(u,12.,6)*.62+.08;}
    float L(vec2 u,float h){return .5+.45*tf(u,6.,6)+.75*(h-.5)+.18*(wor(u+vec2(tf(u,3.,4),tf(u+.4,3.,4))*.09,7.).z-.5);}`,
  gnd: `float H(vec2 u){vec3 a=wor(u+tf(u,8.,3)*.02,26.),b=wor(u+.2,61.);return .5*(1.-a.x)+.35*(1.-b.x)*(.5+a.z)+tf(u,9.,5)*.5;}
    float L(vec2 u,float h){return .5+.55*tf(u,5.,5)+.55*(h-.55);}`,
  peb: `float H(vec2 u){vec3 a=wor(u,11.),b=wor(u+.37,27.);float p=1.-smoothstep(0.,.62,a.x)*.95,q=(1.-smoothstep(0.,.6,b.x))*.55;return max(p*(.6+.4*a.z),q)+tf(u,30.,3)*.1;}
    float L(vec2 u,float h){vec3 a=wor(u,11.),b=wor(u+.37,27.);return .25+.55*mix(b.z,a.z,step(.35,1.-a.x))+.35*(h-.4);}`,
  wat: `float H(vec2 u){vec2 w=vec2(tf(u,4.,3),tf(u+.5,4.,3))*.03;float r=1.-abs(tf(u+w,5.,3))*2.;return r*.26+tf(u+w.yx,9.,5)*.95+.32;}
    float L(vec2 u,float h){return h;}`,
  foam: `float H(vec2 u){vec2 w=vec2(tf(u,5.,4),tf(u+.5,5.,4))*.07;vec3 a=wor(u+w,9.),b=wor(u+w*1.3+.21,21.),c=wor(u+w*.5+.6,47.);
      float l=1.-smoothstep(.0,.30,a.y-a.x),m=1.-smoothstep(0.,.32,b.y-b.x),n=1.-smoothstep(0.,.4,c.y-c.x);
      return sat(l*.50+m*.34+n*.16+tf(u,7.,5)*.55);}
    float L(vec2 u,float h){return h;}`,
};
export function makeTextures(r, size) {
  const out = {};
  for (const [k, src] of Object.entries(TEX)) {
    const rt = new THREE.WebGLRenderTarget(size, size, { type: THREE.UnsignedByteType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, depthBuffer: false, anisotropy: 8 });
    const m = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3, uniforms: { uP: { value: 1 } }, vertexShader: VS_FULL,
      fragmentShader: `precision highp float;\n#define sat(x) clamp(x,0.,1.)\n${TILE}out vec4 O;\n${src}
      void main(){float e=1.5/${size}.;float h=H(vU),a=H(vU+vec2(e,0)),b=H(vU+vec2(0,e)),c=H(vU-vec2(e,0)),d=H(vU-vec2(0,e));vec2 g=vec2(a-c,b-d)*${k === 'wat' ? '14.' : k === 'foam' ? '6.' : '7.'};
      O=vec4(sat(L(vU,h)),clamp(g*.25+.5,0.,1.),sat(h));}`, depthTest: false, depthWrite: false,
    });
    full(r, m, rt); m.dispose(); out[k] = rt.texture;
  }
  U.uRock.value = out.rock; U.uGnd.value = out.gnd; U.uPeb.value = out.peb; U.uWat.value = out.wat; U.uFoam.value = out.foam;
}

// ---------- 하늘 (구름을 한 번만 광선 추적해 파노라마로 굽는다) ----------
let vol = null;
function noiseVolume() {
  const N = 64, d = new Uint8Array(N * N * N * 2), R = rng(5), P = [6, 13].map(c => Array.from({ length: c ** 3 }, () => [R(), R(), R()]));
  const w = (x, y, z, q) => { const c = q ? 13 : 6, a = P[q]; x *= c; y *= c; z *= c; const X = x | 0, Y = y | 0, Z = z | 0; let m = 9; for (let k = -1; k < 2; k++) for (let j = -1; j < 2; j++) for (let i = -1; i < 2; i++) { const p = a[((Z + k + c) % c) * c * c + ((Y + j + c) % c) * c + ((X + i + c) % c)], dx = X + i + p[0] - x, dy = Y + j + p[1] - y, dz = Z + k + p[2] - z, l = dx * dx + dy * dy + dz * dz; if (l < m) m = l; } return 1 - Math.min(1, Math.sqrt(m)); };
  for (let z = 0, i = 0; z < N; z++) for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const a = x / N, b = y / N, c = z / N; d[i++] = 255 * w(a, b, c, 0); d[i++] = 255 * w(a, b, c, 1); }
  const t = new THREE.Data3DTexture(d, N, N, N); t.format = THREE.RGFormat; t.minFilter = t.magFilter = THREE.LinearFilter; t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping; t.needsUpdate = true; return t;
}
export function* makeSky(r, preset, W) {
  vol ||= noiseVolume();
  const p = PRESETS[preset], H = W / 2, el = p.el * Math.PI / 180, az = p.az * Math.PI / 180;
  U.uSun.value.set(Math.cos(el) * Math.sin(az), Math.sin(el), -Math.cos(el) * Math.cos(az));
  U.uSunC.value.setRGB(...p.sun); U.uAmbU.value.setRGB(...p.amb); U.uAmbD.value.setRGB(...p.ambD); U.uFogC.value.setRGB(...p.fog); U.uFogS.value.setRGB(...p.fogS);
  const rt = new THREE.WebGLRenderTarget(W, H, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, wrapS: THREE.RepeatWrapping, depthBuffer: false });
  const V = a => ({ value: new THREE.Vector3(...a) });
  const m = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3, depthTest: false, depthWrite: false, vertexShader: VS_FULL,
    uniforms: { uV: { value: vol }, S: U.uSun, uZ: V(p.zen), uM: V(p.mid), uHz: V(p.hor), uG: V(p.glow), uSC: V(p.sun), uA: V(p.amb), uCov: { value: p.cloud } },
    fragmentShader: /* glsl */`precision highp float;precision highp sampler3D;in vec2 vU;out vec4 O;uniform sampler3D uV;uniform vec3 S,uZ,uM,uHz,uG,uSC,uA;uniform float uCov;
    #define sat(x) clamp(x,0.,1.)
    vec3 base(vec3 d){float y=max(d.y,0.),c=dot(d,S);vec3 k=mix(uHz,uM,smoothstep(0.,.20,y));k=mix(k,uZ,smoothstep(.10,.75,y));
      vec2 a=normalize(d.xz+1e-5),b=normalize(S.xz);float h=dot(a,b)*.5+.5;k=mix(k*vec3(.78,.88,1.06),k,mix(1.,h,exp(-y*3.)));
      k+=uG*(pow(sat(c),6.)*.28+pow(sat(c),48.)*.75+pow(sat(c),700.)*5.)+uSC*30.*smoothstep(.99965,.9998,c);return k;}
    vec3 sm(vec3 p){p=p*64.+.5;vec3 i=floor(p),f=fract(p);f=f*f*f*(f*(f*6.-15.)+10.);return (i+f-.5)/64.;}
    float cov(vec2 q){return texture(uV,sm(vec3(q*.000052,.31))).r*.58+texture(uV,sm(vec3(q*.00016+.3,.77))).r*.34+texture(uV,vec3(q*.0006,.2)).g*.10;}
    float dens(vec3 q,bool hi){float h=(q.y-900.)/1500.;if(h<0.||h>1.)return 0.;
      float c=cov(q.xz),top=smoothstep(uCov,uCov+.22,c);float sh=smoothstep(0.,.07,h)*smoothstep(top*1.0,top*.35,h);
      float n=texture(uV,sm(q*vec3(.00036,.00042,.00036))).r*.6+texture(uV,q*.00095+.4).r*.28;if(hi)n+=(texture(uV,q*.0021).g-.5)*.26+(texture(uV,q*.0052).g-.5)*.10;
      return sat((n+sh*.62-.84)*5.5)*step(.001,top);}
    void main(){float az=(vU.x-.5)*6.2831853,e=(vU.y-.2)/.8*1.5707963;vec3 d=vec3(cos(e)*sin(az),sin(e),-cos(e)*cos(az));
      vec3 col=base(d);
      if(d.y>.012){
        // 높은 새털구름
        vec2 c=d.xz/(d.y+.12)*1.5;float ci=texture(uV,vec3(c*vec2(.16,.5)+texture(uV,vec3(c*.13,.2)).r*.25,.5)).r*.6+texture(uV,vec3(c*vec2(.5,1.3),.1)).g*.4;ci=smoothstep(.50,.86,ci)*smoothstep(.02,.35,d.y)*.42;
        col=mix(col,uSC*.21+uA*.35,ci);
        float t0=900./d.y,t1=min(2400./d.y,30000.);t0=min(t0,30000.);const int N=72;float dt=(t1-t0)/float(N),T=1.;vec3 L=vec3(0);
        float cs=dot(d,S),ph=.45+.9*pow(cs*.5+.5,8.)+1.6*pow(sat(cs),40.);
        float j=fract(sin(dot(gl_FragCoord.xy,vec2(12.9898,78.233)))*43758.5453);
        if(dt>0.)for(int i=0;i<N;i++){vec3 q=d*(t0+dt*(float(i)+j));float n=dens(q,true);if(n<=0.)continue;
          float od=0.;for(int k=1;k<=5;k++)od+=dens(q+S*float(k*k)*32.,k<3)*float(2*k-1)*32.;
          float h=(q.y-900.)/1500.;float be=exp(-od*.0085)*.80+exp(-od*.0018)*.24;
          vec3 l=uSC*be*ph*.40+uA*(.42+.55*h)+uHz*.10;float a=1.-exp(-n*dt*.0105);
          float fa=exp(-length(q)*.000045);l=mix(base(normalize(vec3(d.x,.03,d.z)))*.9,l,fa);
          L+=T*a*l;T*=1.-a;if(T<.01)break;}
        float fade=smoothstep(.012,.07,d.y);col=mix(col,L+col*T,fade);
      }
      O=vec4(min(col,vec3(60.)),1.);}`,
  });
  r.setRenderTarget(rt); r.clear(); const strips = 16; // 긴 드로콜 하나로 GPU 가 멈추지 않도록 나눠 그린다
  rt.scissorTest = true;
  for (let i = 0; i < strips; i++) { rt.scissor.set(0, i * H / strips, W, H / strips); rt.texture.generateMipmaps = i === strips - 1; full(r, m, rt); yield i / strips; }
  U.uPano.value?.dispose?.(); U.uPano.value = rt.texture; m.dispose(); return p;
}

export function uploadRiver(R, skyvis) {
  const n = LEN * 2 + 2, d = new Float32Array(n * 2 * 4);
  for (let i = 0; i < n; i++) { const s = Math.min(i / 2, LEN); d.set([R.at(R.cx, s), R.at(R.cz, s), R.elev[Math.min(i, R.elev.length - 1)], R.at(R.hw, s)], i * 4); d.set([R.at(R.tx, s), R.at(R.tz, s), R.arc[Math.min(i, R.arc.length - 1)], R.at(R.spd, s)], (n + i) * 4); }
  const t = new THREE.DataTexture(d, n, 2, THREE.RGBAFormat, THREE.FloatType); t.needsUpdate = true; U.uR1.value = t;
  const h = THREE.DataUtils.toHalfFloat, a = new Uint16Array(NS * NT * 4), b = new Uint16Array(NS * NT * 4);
  for (let i = 0; i < NS; i++) for (let j = 0; j < NT; j++) {
    const k = i * NT + j, o = (j * NS + i) * 4;
    a[o] = h(R.H[k]); a[o + 1] = h(R.U[k]); a[o + 2] = h(R.V[k]); a[o + 3] = h(R.F[k]);
    b[o] = h(R.Rg[k]); b[o + 1] = h(R.Dp[k]); b[o + 2] = h(skyvis(i * CELL, (j + .5) * CELL - TR)); b[o + 3] = h(1);
  }
  for (const [q, u] of [[a, U.uRA], [b, U.uRB]]) { const x = new THREE.DataTexture(q, NS, NT, THREE.RGBAFormat, THREE.HalfFloatType); x.minFilter = x.magFilter = THREE.LinearFilter; x.needsUpdate = true; u.value = x; }
}
