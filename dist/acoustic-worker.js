import {hum,room,stereo,align} from './acoustics.js';
self.onmessage=({data})=>{
  try{
    const {id,channels,rate,setting,reference,rows}=data;
    const result=reference ? align(rows,reference) :
      id==='hum' ? hum(channels[0],rate,setting) :
      id==='room' ? room(channels[0],rate) :
      stereo(channels[0],channels[1],rate,setting);
    self.postMessage({result});
  }catch(error){self.postMessage({error:error.message});}
};
