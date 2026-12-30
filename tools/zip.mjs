// Narrow ZIP32 writer for local release assets. No directory traversal,
// timestamps, account names, filesystem permissions, comments or extra fields.
import {crc32,deflateRawSync,inflateRawSync} from 'node:zlib';
import assert from 'node:assert/strict';
const u16=n=>{const b=Buffer.alloc(2);b.writeUInt16LE(n);return b};
const u32=n=>{const b=Buffer.alloc(4);b.writeUInt32LE(n);return b};
const group=(...parts)=>Buffer.concat(parts);
export function zip(entries){
  const local=[],central=[],seen=new Set();
  let offset=0;
  for(const [name,bytes] of [...entries].sort(([a],[b])=>a<b?-1:a>b?1:0)){
    const key=name.toLowerCase();
    assert(!seen.has(key)&&!name.startsWith('/')&&!name.includes('..')&&
      /^[\p{L}\p{N}_.@/-]+$/u.test(name),'Invalid archive name: '+name);
    seen.add(key);
    const raw=Buffer.from(bytes);
    const filename=Buffer.from(name);
    const stored=name.endsWith('.gz');
    const data=stored?raw:deflateRawSync(raw,{level:9});
    const common=group(u16(20),u16(0x0800),u16(stored?0:8),u16(0),u16(33),
      u32(crc32(raw)),u32(data.length),u32(raw.length),u16(filename.length),u16(0));
    const head=group(u32(0x04034b50),common,filename);
    local.push(head,data);
    central.push(group(u32(0x02014b50),u16(20),common,Buffer.alloc(10),u32(offset),filename));
    offset+=head.length+data.length;
  }
  const index=Buffer.concat(central);
  const count=seen.size;
  const end=group(u32(0x06054b50),u32(0),u16(count),u16(count),u32(index.length),u32(offset),u16(0));
  return group(...local,index,end);
}

export function verifyZip(buffer,expected){
  const end=buffer.length-22;
  const u32=p=>buffer.readUInt32LE(p);
  const u16=p=>buffer.readUInt16LE(p);
  assert.equal(u32(end),0x06054b50);
  assert.equal(u16(end+10),expected.size);
  const seen=new Set();
  let p=u32(end+16),next=0;
  for(let i=0;i<expected.size;i++){
    assert.equal(u32(p),0x02014b50);
    const n=u16(p+28),q=u32(p+42);
    const name=buffer.subarray(p+46,p+46+n).toString();
    assert(!seen.has(name)&&expected.has(name),'Unexpected archive entry: '+name);
    assert.equal(q,next);assert.equal(u32(q),0x04034b50);
    assert(buffer.subarray(q+4,q+30).equals(buffer.subarray(p+6,p+32)));
    assert.equal(buffer.subarray(q+30,q+30+n).toString(),name);
    const start=q+30+n;
    next=start+u32(p+20);
    const compressed=buffer.subarray(start,next);
    const raw=u16(p+10)===8?inflateRawSync(compressed):compressed;
    assert.equal(raw.length,u32(p+24));
    assert.equal(crc32(raw),u32(p+16));
    assert(raw.equals(expected.get(name)),'Corrupt entry: '+name);
    seen.add(name);p+=46+n;
  }
  assert.equal(next,u32(end+16));
  assert.equal(p,end);
}
