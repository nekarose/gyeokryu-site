// 강물 표면: 굴절 + 깊이별 흡수 + 화면공간 반사 + 역광 투과 + 흐르는 거품 + 보트 물결 시뮬레이션
import * as THREE from 'three';
import { LEN } from './river.js';
import { mat, full, U, VS_FULL } from './gfx.js';

const WIN = 56, RES = 448; // 보트 주변 상호작용 창(m)

export class Water {
  constructor(R, q) {
    this.R = R; this.group = new THREE.Group(); this.splats = Array.from({ length: 10 }, () => new THREE.Vector4()); this.splatB = Array.from({ length: 10 }, () => new THREE.Vector4()); this.nS = 0;
    const mk = () => new THREE.WebGLRenderTarget(RES, RES, { type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false });
    this.a = mk(); this.b = mk(); this.org = new THREE.Vector2(-999, 0); this.prev = new THREE.Vector2(-999, 0);
    this.sim = mat({
      river: true, depthTest: false, depthWrite: false, vs: VS_FULL, uniforms: { uPv: { value: null }, uOrg: { value: this.org }, uSh: { value: new THREE.Vector2() }, uDt: { value: 0 }, uSpA: { value: this.splats }, uSpB: { value: this.splatB }, uN: { value: 0 } },
      fs: `in vec2 vU;uniform sampler2D uPv;uniform vec2 uOrg,uSh;uniform float uDt;uniform vec4 uSpA[10],uSpB[10];uniform int uN;
      void main(){vec2 st=uOrg+(vU-.5)*${WIN}.;vec4 F=rA(st);vec2 u=vU+uSh-F.yz*uDt/${WIN}.;float e=1./${RES}.;
        vec4 c=texture(uPv,u);float n=(texture(uPv,u+vec2(e,0)).g+texture(uPv,u-vec2(e,0)).g+texture(uPv,u+vec2(0,e)).g+texture(uPv,u-vec2(0,e)).g)*.25;
        float h=c.g+(c.g-c.b)*.985+(n-c.g)*.62;h*=.982;float f=c.r*exp(-uDt*.62)-uDt*.03;
        if(any(lessThan(u,vec2(.004)))||any(greaterThan(u,vec2(.996)))){h=0.;c.g=0.;f=0.;}
        for(int i=0;i<uN;i++){vec2 d=st-uSpA[i].xy;vec2 ax=uSpB[i].xy;vec2 q=vec2(dot(d,ax),dot(d,vec2(-ax.y,ax.x)))/uSpB[i].zw;float g=exp(-dot(q,q)*2.);f+=g*uSpA[i].z;h+=g*uSpA[i].w;}
        O=vec4(clamp(f,0.,1.7),clamp(h,-.7,.7),c.g,1.);}`,
    });
    // 카메라 앞쪽이 촘촘한 격자
    const ss = []; let s = -26, d = .42; while (s < 640) { ss.push(s); if (s > 26) d = Math.min(6, d * 1.022); s += d; }
    const nt = 121, pos = new Float32Array(ss.length * nt * 3), ix = [];
    ss.forEach((v, i) => { for (let j = 0; j < nt; j++) { const a = j / (nt - 1) * 2 - 1; pos.set([v, a, 0], (i * nt + j) * 3); if (i && j) { const k = i * nt + j; ix.push(k - nt - 1, k - nt, k - 1, k - 1, k - nt, k); } } });
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setIndex(new THREE.BufferAttribute(new Uint32Array(ix), 1));
    this.uni = { uS0: { value: 0 }, uIn: { value: null }, uOrg: { value: this.org }, tCol: { value: null }, tDep: { value: null }, uPV: { value: new THREE.Matrix4() }, uIPV: { value: new THREE.Matrix4() }, uRes: { value: new THREE.Vector2() }, uNF: { value: new THREE.Vector2(.4, 14000) } };
    this.mat = mat({
      river: true, uniforms: this.uni, defines: { SSR: q.ssr }, side: THREE.DoubleSide,
      vs: `uniform float uS0;uniform sampler2D uIn;uniform vec2 uOrg;out vec3 vW;out vec2 vST;
      void main(){float s=clamp(floor(uS0/.42)*.42+position.x,0.,${LEN}.-1.5);vec4 a=r1(s,0),b=r1(s,1);float t=position.y*(a.w+3.5);vec2 st=vec2(s,t);
        float h=a.z+rA(st).x+chop(st,rB(st).x);vec2 u=(st-uOrg)/${WIN}.+.5;if(all(greaterThan(u,vec2(0)))&&all(lessThan(u,vec2(1))))h+=texture(uIn,u).g*.8;
        vW=vec3(a.x-b.y*t,h,a.y+b.x*t);vST=st;gl_Position=projectionMatrix*viewMatrix*vec4(vW,1.);}`,
      fs: /* glsl */`in vec3 vW;in vec2 vST;uniform sampler2D uIn,tCol,tDep,uWat,uFoam;uniform vec2 uOrg,uRes,uNF;uniform mat4 uPV,uIPV;
      vec3 wpos(vec2 u,float d){vec4 p=uIPV*vec4(vec3(u,d)*2.-1.,1.);return p.xyz/p.w;}
      float lin(float d){return uNF.x*uNF.y/(uNF.y-d*(uNF.y-uNF.x));}
      void main(){
        vec2 st=vST;float dist=length(uCamP-vW);vec3 V=(uCamP-vW)/dist;vec4 A=rA(st),B=rB(st);vec4 fr=r1(st.x,1);vec3 T=vec3(fr.x,0.,fr.y),Nn=vec3(-fr.y,0.,fr.x);
        float e=.5;float de=(r1(st.x+.4,0).z-r1(st.x-.4,0).z)/.8;
        vec2 g=vec2(rA(st+vec2(e,0)).x-rA(st-vec2(e,0)).x,rA(st+vec2(0,e)).x-rA(st-vec2(0,e)).x)/(2.*e);float fall=smoothstep(.35,1.3,-de);
        g.x+=de;g+=chopG(st,B.x);
        vec2 iu=(st-uOrg)/${WIN}.+.5;vec4 I=vec4(0);if(all(greaterThan(iu,vec2(.01)))&&all(lessThan(iu,vec2(.99)))){I=texture(uIn,iu);float q=1./${RES}.;g+=vec2(texture(uIn,iu+vec2(q,0)).g-texture(uIn,iu-vec2(q,0)).g,texture(uIn,iu+vec2(0,q)).g-texture(uIn,iu-vec2(0,q)).g)/(2.*${(WIN / RES).toFixed(4)})*.8;}
        // 물살을 따라 흐르는 무늬 (두 위상 교차)
        vec2 vel=A.yz*vec2(1.+fall*.8,1.);float sp=length(vel);vec2 uv=vec2(fr.z,st.y);
        float ph=uT*.62+sin(uv.x*.021+sin(uv.y*.09))*.16;float p0=fract(ph),p1=fract(ph+.5),w0=1.-abs(2.*p0-1.);
        vec2 q0=uv-vel*(p0-.5)*1.6,q1=uv-vel*(p1-.5)*1.6+7.3;
        vec2 sq=mix(vec2(1.),vec2(.45,1.15),fall);
        vec4 a0=texture(uWat,q0*.105*sq),a1=texture(uWat,q1*.105*sq),b0=texture(uWat,q0*.37*sq+.2),b1=texture(uWat,q1*.37*sq+.2);
        vec4 wa=mix(a1,a0,w0),wb=mix(b1,b0,w0);vec2 dn=(wa.gb*4.-2.)*.62+(wb.gb*4.-2.)*.42;
        float rg=sat(B.x),amp=(.055+.235*rg+.007*sp)*mix(1.,.55,smoothstep(60.,300.,dist));
        vec2 g2=g+dn*amp;
        vec3 N=normalize(vec3(0,1,0)-T*g2.x-Nn*g2.y),Ng=normalize(vec3(0,1,0)-T*g.x-Nn*g.y);if(dot(N,V)<.02)N=normalize(N+V*(.04-dot(N,V)));
        vec2 su=gl_FragCoord.xy/uRes;
        // 거품
        vec4 f0=mix(texture(uFoam,q1*.17*sq),texture(uFoam,q0*.17*sq),w0),f1=mix(texture(uFoam,q1*.052*sq+.3),texture(uFoam,q0*.052*sq+.3),w0),f2=mix(texture(uFoam,q1*.55*sq),texture(uFoam,q0*.55*sq),w0);
        float d0=lin(texture(tDep,su).r),dw=lin(gl_FragCoord.z);
        vec3 bed=wpos(su,texture(tDep,su).r);float vd=max(0.,vW.y-bed.y);
        float shore=(1.-smoothstep(.0,.42+.3*wa.a,vd))*step(d0,900.)*smoothstep(.02,.25,sp*.08);
        float fo=A.w*1.05+I.r+shore*.42+smoothstep(.25,.75,g.x*-1.)*rg*.25*(1.-fall)+fall*.55;
        float lace=f0.a*.5+f1.a*.32+f2.a*.22;float cov=smoothstep(1.02-fo*.95,1.30-fo*.72,lace+.30);
        float thick=sat((fo-.55)*1.3+(lace-.45)*1.6*sat(fo));
        float bub=sat(fo*.85)*(.35+.65*f1.a); // 수중 기포
        float sh=shadow(vW,Ng,gl_FragCoord.xy);
        float vis=B.z;vec3 amb=ambient(vec3(0,1,0),vis);
        // 굴절
        float near=1.-smoothstep(60.,220.,dist);
        vec2 off=(viewMatrix*vec4(N-Ng*.65,0.)).xy*vec2(.10,.13)/(1.+dist*.12)*sat(vd*1.4+.05);vec2 ru=clamp(su+off,.002,.998);
        float rd=lin(texture(tDep,ru).r);if(rd<dw){ru=su;rd=d0;}
        float th=min(max(0.,rd-dw),40.);vec3 bp=wpos(ru,texture(tDep,ru).r);float dep=max(0.,vW.y-bp.y);
        float path=min(th,dep*2.6+.15)*.55+dep*.45;
        vec3 Tr=exp(-path*vec3(.95,.30,.25)*(1.+bub*2.4));
        vec3 li=uSunC*(.10+.90*sh)*.30*sat(uSun.y*1.2+.25)+amb*.85;
        vec3 deep=mix(vec3(.004,.105,.128),vec3(.012,.205,.215),sat(.35+vis*.5));deep=mix(deep,vec3(.10,.46,.45),bub*.85);
        vec3 col=texture(tCol,ru).rgb*Tr+deep*li*(1.-Tr.g)*1.55;
        // 파도 마루를 통과한 역광
        vec3 sH=normalize(vec3(uSun.x,0.,uSun.z));float crest=smoothstep(.10,1.55,A.x+chop(st,rg)*.7+I.g*.5)*(1.-smoothstep(1.2,2.2,fo));
        float back=pow(sat(dot(-V,normalize(uSun+vec3(0,-.25,0)))*.5+.5),3.);float face=sat(.30+dot(Ng,V)*.95);
        col+=vec3(.018,.50,.42)*uSunC*(.22+.78*sh)*crest*(.06+.38*back)*face;
        // 반사
        vec3 R=reflect(-V,N);R.y=abs(R.y)+.015;float nv=sat(dot(N,V));float F=.02+.98*pow(1.-nv,5.);F*=mix(1.,.62,smoothstep(40.,250.,dist)*rg);
        vec3 env=sky(R,2.0+rg*1.5);float hz=1.-vis;float wall=1.-smoothstep(hz*1.05-.28,hz*1.05+.18,R.y);
        env=mix(env,vec3(.17,.135,.085)*(uSunC*.22+amb*1.3)+vec3(.01,.02,.008),wall);
        #if SSR>0
        {vec3 p=vW+N*.08;float st0=.35+dist*.018,jit=ign(gl_FragCoord.xy);vec3 sr=R;float hit=0.;vec2 hu=vec2(0);float L=st0*(.4+jit);
         for(int i=0;i<SSR;i++){vec3 q=p+sr*L;vec4 c=uPV*vec4(q,1.);if(c.w<=0.)break;vec3 n3=c.xyz/c.w*.5+.5;if(n3.x<0.||n3.x>1.||n3.y<0.||n3.y>1.||n3.z>1.)break;
          float sd=lin(texture(tDep,n3.xy).r),dz=c.w-sd;if(dz>0.&&dz<st0*3.+L*.4){float lo=L/1.36,hi=L;for(int k=0;k<4;k++){float m=(lo+hi)*.5;vec4 c2=uPV*vec4(p+sr*m,1.);vec3 m3=c2.xyz/c2.w*.5+.5;if(c2.w>lin(texture(tDep,m3.xy).r))hi=m;else lo=m;hu=m3.xy;}hit=1.;break;}L=L*1.36+st0*.35;}
         if(hit>.5){vec2 ed=smoothstep(vec2(0),vec2(.10),hu)*smoothstep(vec2(0),vec2(.10),1.-hu);env=mix(env,min(texture(tCol,hu).rgb,vec3(6.)),ed.x*ed.y*.92);}}
        #endif
        float kf=1.-cov*.92;col=mix(col,env,F*kf*(1.-fall*.6));
        vec3 H=normalize(V+uSun);float nh=sat(dot(N,H));float ro=.13+.10*rg+smoothstep(20.,200.,dist)*.12;float spc=D_ggx(nh,ro)*(.02+.98*pow(1.-sat(dot(V,H)),5.));
        col+=uSunC*min(spc*.55,7.)*sh*sat(uSun.y*4.)*kf;
        // 거품 음영
        vec2 fg=(f0.gb*4.-2.)*.55+(f2.gb*4.-2.)*.35;vec3 Nf=normalize(vec3(0,1,0)-T*(g.x*.9+fg.x*.95)-Nn*(g.y*.9+fg.y*.95));
        float fl=sat(dot(Nf,uSun)*.72+.28),ao=.42+.58*smoothstep(.25,.80,lace);
        vec3 fc=mix(vec3(.60,.83,.83),vec3(.95,.955,.95),thick)*(uSunC*fl*sh*.335+uSunC*.09*back*sh+amb*.74*ao+uSunC*.025)*mix(.80,1.,ao);
        fc=mix(fc,fc*vec3(.62,.86,.90),(1.-thick)*.55);
        col=mix(col,fc,cov*mix(.80,.99,thick));
        col=mix(texture(tCol,su).rgb,col,smoothstep(0.,.10,vd+step(900.,d0)+max(0.,d0-dw)*.35));
        O=vec4(fog(col,vW),1.);}`,
    });
    this.mesh = new THREE.Mesh(g, this.mat); this.mesh.frustumCulled = false; this.group.add(this.mesh);
    // 호수 바깥쪽 평면
    const lg = new THREE.PlaneGeometry(3600, 3600, 1, 1); lg.rotateX(-Math.PI / 2);
    this.lake = new THREE.Mesh(lg, mat({
      vs: 'out vec3 vW;void main(){vec4 w=modelMatrix*vec4(position,1.);vW=w.xyz;gl_Position=projectionMatrix*viewMatrix*w;}',
      fs: `in vec3 vW;uniform sampler2D uWat;void main(){vec3 V=normalize(uCamP-vW);float d=length(uCamP-vW);vec2 p=vW.xz;vec4 a=texture(uWat,p*.03+uT*.006),b=texture(uWat,p*.11-uT*.012);vec2 g=((a.gb*4.-2.)*.5+(b.gb*4.-2.)*.4)*.085/(1.+d*.004);
      vec3 N=normalize(vec3(-g.x,1.,-g.y));vec3 R=reflect(-V,N);R.y=abs(R.y)+.01;float F=.02+.98*pow(1.-sat(dot(N,V)),5.);vec3 env=sky(R,2.);env=mix(env,vec3(.10,.12,.12)*uAmbU*1.2+fogCol(R)*.25,(1.-smoothstep(.05,.24,R.y))*.65);
      vec3 c=mix(vec3(.010,.19,.21)*(uSunC*.22+uAmbU*.7),env,F);vec3 H=normalize(V+uSun);c+=uSunC*min(D_ggx(sat(dot(N,H)),.16)*.03,5.);O=vec4(fog(c,vW),1.);}`, }));
    this.lake.position.set(R.cx[LEN], R.lakeY - .22, R.cz[LEN] - 1800 + 262); this.group.add(this.lake);
  }
  splat(s, t, foam, h, ax = 1, ay = 0, rx = .6, ry = .6) { if (this.nS >= 10) return; this.splats[this.nS].set(s, t, foam, h); this.splatB[this.nS++].set(ax, ay, rx, ry); }
  simulate(r, s, dt) {
    const cell = WIN / RES, o = this.prev.copy(this.org), u = this.sim.uniforms; this.org.set(Math.round((s + 8) / cell) * cell, 0);
    u.uSh.value.set((this.org.x - o.x) / WIN, 0); u.uPv.value = this.a.texture; u.uDt.value = dt; u.uN.value = this.nS; this.nS = 0;
    full(r, this.sim, this.b);[this.a, this.b] = [this.b, this.a]; this.uni.uIn.value = this.a.texture;
  }
  frame(cam, s, rt) {
    const u = this.uni; u.uS0.value = s; u.tCol.value = rt.texture; u.tDep.value = rt.depthTexture; u.uRes.value.set(rt.width, rt.height); u.uNF.value.set(cam.near, cam.far);
    u.uPV.value.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse); u.uIPV.value.copy(u.uPV.value).invert(); this.lake.visible = s > 2150;
  }
}
