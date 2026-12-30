// Only used by the isolated test pages. No microphone or system capture.
export function installMeter(){
   const connect=GainNode.prototype.connect;
   GainNode.prototype.connect=function(dest,...args){
     const result=connect.call(this,dest,...args);
     if(dest===this.context.destination){
       const analyser=window.testMeter=this.context.createAnalyser();
       analyser.fftSize=16384;analyser.smoothingTimeConstant=0;
       connect.call(this,analyser);
     }
     return result;
   };
}
export function readMeter(){
     const a=window.testMeter,sr=a.context.sampleRate;
     const bins=new Float32Array(a.frequencyBinCount),pcm=new Float32Array(a.fftSize);
     a.getFloatFrequencyData(bins);a.getFloatTimeDomainData(pcm);
     let best=1,quiet=Infinity;
     for(let i=2;i<bins.length-1;i++)if(bins[i]>bins[best])best=i;
     // Quadratic interpolation of the log spectrum between FFT bins.
     const l=bins[best-1],m=bins[best],r=bins[best+1];
     const peak=(best+.5*(l-r)/(l+r-2*m))*sr/pcm.length;
     for(let i=0;i+512<=pcm.length;i+=512){
       let sum=0;for(let j=0;j<512;j++)sum+=pcm[i+j]**2;
       quiet=Math.min(quiet,Math.sqrt(sum/512));
     }
     return {peak:+peak.toFixed(2),minRms:+quiet.toFixed(5)};
}
