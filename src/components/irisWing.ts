// Each membrane is a radial mesh. Paired cubic outlines map the painted
// forewing and hindwing from the approved 1536 x 1024 art sheet to rest pose.
const outlines = [
  {
    shape: [0,0, 11,-44,69,-111,116,-104, 147,-100,157,-69,141,-42,
      134,-6,101,20,59,9, 34,6,18,4,0,0],
    paint: [487,518, 445,233,283,25,178,29, 88,30,16,120,66,265,
      62,411,160,518,316,503, 396,497,452,497,487,518],
  },
  {
    shape: [0,0, 29,0,88,3,104,36, 128,82,83,104,51,89,
      22,77,8,44,0,0],
    paint: [470,536, 392,534,218,515,148,514, 30,570,50,755,181,720,
      280,682,389,574,470,536],
  }
];

function cubic(points: number[], start: number, u: number) {
  const v = 1-u;
  return v*v*v*points[start]+3*v*v*u*points[start+2]+3*v*u*u*points[start+4]+u*u*u*points[start+6];
}

function membrane() {
  const vertices: number[] = [], indices: number[] = [];
  const rows = 26, steps = 22;
  for (const rear of [1,0]) for (const side of [-1,1]) {
    const {shape,paint} = outlines[rear];
    for (let a=0; a<shape.length-2; a+=6) {
      const base = vertices.length/6;
      for (let i=0; i<=steps; i++) {
        const x = cubic(shape,a,i/steps), y = cubic(shape,a+1,i/steps);
        const tx = cubic(paint,a,i/steps), ty = cubic(paint,a+1,i/steps);
        for (let j=0; j<=rows; j++) {
          const r = j/rows;
          vertices.push(x*r,y*r,(paint[0]+r*(tx-paint[0]))/1536,
            (paint[1]+r*(ty-paint[1]))/1024,side,rear);
          if (i && j) {
            const k = base+i*(rows+1)+j;
            indices.push(k-rows-2,k-1,k,k,k-rows-1,k-rows-2);
          }
        }
      }
    }
  }
  return { vertices: new Float32Array(vertices), indices: new Uint16Array(indices) };
}

const vertex = `
attribute vec4 point;
attribute vec2 wing;
uniform vec4 pose; // wingbeat, bank, pitch, animation weight
uniform vec2 size;
uniform float folded;
varying vec2 uv;
varying float light;
mat2 rotate(float a) {return mat2(cos(a),sin(a),-sin(a),cos(a));}
void main(){
  float side=wing.x, rear=wing.y;
  float radius=length(point.xy)/168.;
  float phase=pose.x - .56*rear*smoothstep(18.,75.,point.y) - .72*radius;
  float beat=.5-.5*cos(phase);
  float roll=.13*sin(.42*pose.x)*pose.w*(1.-folded);
  float angle=pose.w*(.09+.92*beat+.19*radius*radius) + side*roll;
  // A resting butterfly holds the two membranes nearly parallel above the body.
  angle=mix(angle,1.43+.05*radius,smoothstep(.55,1.,folded));
  // Vary bend along the span and delay each tip as the wing reverses.
  vec3 p=vec3(point.xy,0.);
  p.y += pose.w*radius*radius*(6.*sin(phase)-4.);
  p.z = pose.w*(.0012*p.y*p.y + .0008*p.x*p.x - rear*(2.+.026*p.x));
  p.xz = rotate(angle)*p.xz;
  p.x *= side;
  // Turn both wings into a three-quarter profile as the body settles.
  p.xz = rotate(folded*.94)*p.xz;
  p.yz = rotate(pose.z)*p.yz;
  p.xy = rotate(pose.y)*p.xy;
  float q=1.-p.z/720.;
  gl_Position=vec4(p.xy*size,-p.z/380.,q);
  uv=point.zw;
  light=1.02-.16*beat*pose.w+.075*side*sin(angle)+.04*radius;
  light-=rear*.17*exp(-point.y*point.y/320.);
}`;
const fragment = `
precision mediump float;
varying vec2 uv;
varying float light;
uniform sampler2D art;
void main(){
  gl_FragColor=vec4(texture2D(art,uv).rgb*light,1.);
}`;

export function createIris(canvas: HTMLCanvasElement, image: HTMLImageElement) {
  const gl = canvas.getContext("webgl", {alpha:true, antialias:true, depth:true});
  if (!gl) return null;
  const program = gl.createProgram()!;
  for (const [type,source] of [[gl.VERTEX_SHADER,vertex],[gl.FRAGMENT_SHADER,fragment]] as const) {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader,source);
    gl.compileShader(shader);
    gl.attachShader(program,shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program,gl.LINK_STATUS)) {
    gl.deleteProgram(program);
    return null;
  }
  gl.useProgram(program);
  const {vertices,indices} = membrane();
  const buffer = gl.createBuffer(), index = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER,buffer);
  gl.bufferData(gl.ARRAY_BUFFER,vertices,gl.STATIC_DRAW);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,index);
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,indices,gl.STATIC_DRAW);
  for (const [name,n,offset] of [["point",4,0],["wing",2,16]] as const) {
    const loc = gl.getAttribLocation(program,name);
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc,n,gl.FLOAT,false,24,offset);
  }
  const texture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D,texture);
  for(const axis of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D,axis,gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);
  gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,image);
  gl.enable(gl.DEPTH_TEST);
  const folded=gl.getUniformLocation(program,"folded");
  const pose=gl.getUniformLocation(program,"pose"), size=gl.getUniformLocation(program,"size");
  return {
    draw(phase:number, bank:number, pitch:number, strength:number, extent:number, fold=0) {
      gl.viewport(0,0,canvas.width,canvas.height);
      gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
      gl.uniform1f(folded,fold);
      gl.uniform2f(size,2/extent,-2/extent);
      gl.uniform4f(pose,phase,bank,pitch,strength);
      gl.drawElements(gl.TRIANGLES,indices.length,gl.UNSIGNED_SHORT,0);
    },
    dispose() {
      gl.deleteTexture(texture);
      gl.deleteBuffer(index);
      gl.deleteBuffer(buffer);
      gl.deleteProgram(program);
    }
  };
}
