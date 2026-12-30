// Listen to the player's Web Audio graph in an isolated browser. The fixtures
// contain a 440 Hz EAC3 centre channel and a 770 Hz stereo AAC track.
import assert from 'node:assert/strict';
import {installMeter,readMeter} from './meter.mjs';
import {launch} from './platform.mjs';

const run=await launch(process.argv[2]||'dist',{autoplay:true});
const page=run.context.pages()[0],errors=[],rows=[];
page.on('pageerror',e=>errors.push(String(e)));
try{
 await page.addInitScript(installMeter);
 await page.goto('chrome-extension://'+run.id+'/player.html');
 await page.locator('#videoFile').setInputFiles('tests/.media/movie.mkv');
 const playing=()=>page.waitForFunction(()=>window.testMeter?.context.state==='running'&&
   document.getElementById('play').title.startsWith('暂停')&&document.getElementById('status').hidden,null,{timeout:6500});
 await playing();
 const change=(id,value)=>page.evaluate(([key,v])=>{
   const el=document.getElementById(key);el.value=v;el.dispatchEvent(new Event('change'));
 },[id,String(value)]);
 const clock=()=>page.evaluate(()=>[+document.getElementById('timeline').value,window.testMeter.context.currentTime]);
 async function listen(track,speed,hz){
   await change('speed',speed);await playing();
   await page.waitForTimeout(350);
   const [start,wall]=await clock();
   await page.waitForTimeout(600);
   const [end,now]=await clock();
   const measured=await page.evaluate(readMeter);
   const row={track,speed,hz,...measured,clockError:+Math.abs(end-start-(now-wall)*speed).toFixed(3)};
   rows.push(row);console.log(JSON.stringify(row));
 }
 for(const speed of [1,1.25,1.5,1.75,2,.75,.5,1])await listen('EAC3',speed,440);
 await change('speed',1.5);await playing();
 await page.locator('#play').click();
 await page.waitForFunction(()=>window.testMeter.context.state==='suspended',null,{timeout:2500});
 await change('timeline',4);
 await page.locator('#largePlay').click();
 await playing();await listen('EAC3 replay',1.5,440);
 await change('audio',1);await playing();
 for(const speed of [1.5,2,.75,1])await listen('AAC',speed,770);
 assert.deepEqual(errors,[]);
 for(const row of rows){
   assert(Math.abs(row.peak-row.hz)<2,'Pitch changed '+JSON.stringify(row));
   assert(row.minRms>.002,'Dropout '+JSON.stringify(row));
   assert(row.clockError<.24,'Clock mismatch '+JSON.stringify(row));
 }
 console.log('Pitch, media time, track switch, pause and seek passed');
}finally{await run.close()}
