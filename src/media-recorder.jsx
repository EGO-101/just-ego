import React,{useEffect,useRef,useState} from 'react';
import {Mic,Video,Square,Send,X,RotateCcw,Shield,Play} from 'lucide-react';
const MAX_BYTES=20*1024*1024, DURATION=60;
export default function MediaRecorderPanel({kind,onClose,onSend}){
 const [status,setStatus]=useState('idle'),[seconds,setSeconds]=useState(0),[clip,setClip]=useState(null),[url,setUrl]=useState(''),[error,setError]=useState('');
 const videoRef=useRef(null),stream=useRef(null),rec=useRef(null),chunks=useRef([]),count=useRef(0),startAt=useRef(0),timer=useRef(null),alive=useRef(true),discard=useRef(false),objectUrl=useRef('');
 const isVideo=kind==='video';
 function stopTracks(){stream.current?.getTracks().forEach(t=>t.stop());stream.current=null;clearInterval(timer.current);timer.current=null;}
 function clearClip(){if(objectUrl.current)URL.revokeObjectURL(objectUrl.current);objectUrl.current='';setClip(null);setUrl('');}
 function stop(){const r=rec.current;if(r&&r.state!=='inactive')r.stop();else stopTracks();}
 useEffect(()=>{alive.current=true;return()=>{alive.current=false;discard.current=true;try{stop()}catch{}stopTracks();if(objectUrl.current)URL.revokeObjectURL(objectUrl.current)}},[]);
 useEffect(()=>{if(status==='recording'&&isVideo&&videoRef.current&&stream.current){videoRef.current.srcObject=stream.current;videoRef.current.play().catch(()=>{})}},[status,isVideo]);
 async function begin(){
  if(status==='requesting'||status==='recording')return;
  if(!isSecureContext||!navigator.mediaDevices?.getUserMedia||!window.MediaRecorder){setError('Brauzer yozib olishni qo‘llamayapti. HTTPS va zamonaviy brauzerdan foydalaning.');return;}
  clearClip();setError('');setSeconds(0);setStatus('requesting');discard.current=false;chunks.current=[];count.current=0;
  try{
   const s=await navigator.mediaDevices.getUserMedia(isVideo?{audio:true,video:{width:{ideal:640},height:{ideal:480},frameRate:{ideal:20},facingMode:{ideal:'user'}}}:{audio:{echoCancellation:true,noiseSuppression:true},video:false});
   if(!alive.current){s.getTracks().forEach(t=>t.stop());return;}
   stream.current=s;
   const candidates=isVideo?['video/webm;codecs=vp8,opus','video/webm','video/mp4']:['audio/webm;codecs=opus','audio/webm','audio/mp4','audio/ogg;codecs=opus'];
   const mime=candidates.find(x=>MediaRecorder.isTypeSupported(x));
   const options=isVideo?{videoBitsPerSecond:650000,audioBitsPerSecond:64000}:{audioBitsPerSecond:64000};
   if(mime)options.mimeType=mime;
   const r=new MediaRecorder(s,options);rec.current=r;
   r.ondataavailable=e=>{if(!e.data.size||discard.current)return;count.current+=e.data.size;if(count.current<=MAX_BYTES){chunks.current.push(e.data)}else{discard.current=true;if(alive.current)setError('Yozuv hajmi 20 MiB dan oshdi. Qisqaroq yozing.');stop();}};
   r.onerror=()=>{discard.current=true;stopTracks();if(alive.current){setError('Qurilma yozuvni tugata olmadi.');setStatus('idle');}};
   r.onstop=()=>{stopTracks();if(!alive.current)return;if(discard.current||!chunks.current.length){setStatus('idle');return;}
    const type=r.mimeType||chunks.current[0].type||(isVideo?'video/webm':'audio/webm');
    const blob=new Blob(chunks.current,{type});const extension=type.includes('mp4')?(isVideo?'mp4':'m4a'):type.includes('ogg')?'ogg':'webm';
    const name=(isVideo?'video-':'voice-')+Date.now()+'.'+extension;
    const result=new File([blob],name,{type});objectUrl.current=URL.createObjectURL(result);setUrl(objectUrl.current);setClip(result);setStatus('review');};
   r.start(250);startAt.current=Date.now();setStatus('recording');timer.current=setInterval(()=>{const n=Math.floor((Date.now()-startAt.current)/1000);setSeconds(n);if(n>=DURATION)stop();},250);
  }catch(e){stopTracks();if(!alive.current)return;setError(e.name==='NotAllowedError'?'Mikrofon yoki kamera ruxsati berilmadi.':'Qurilmaga ulanib bo‘lmadi: '+e.message);setStatus('idle');}
 }
 function cancel(){discard.current=true;try{stop()}catch{}stopTracks();onClose();}
 function send(){if(!clip||status!=='review')return;onSend(clip);onClose();}
 return <div className="record-panel">
  <div className={'record-stage '+(status==='recording'?'recording':'')}>
  {isVideo&&(status==='recording'||status==='review')?<video key={status} ref={videoRef} src={status==='review'?url:undefined} muted={status==='recording'} playsInline autoPlay={status==='recording'} controls={status==='review'}/>:<div className="record-orb">{isVideo?<Video size={38}/>:<Mic size={38}/>}</div>}
  {status==='review'&&!isVideo&&<audio controls src={url}/>}
  {status==='recording'&&<div className="record-clock"><i/> {String(Math.floor(seconds/60)).padStart(2,'0')}:{String(seconds%60).padStart(2,'0')} / 01:00</div>}
  <strong>{status==='review'?'Yozuv tayyor':status==='recording'?'Yozilmoqda':status==='requesting'?'Ruxsat kutilmoqda':isVideo?'Video xabar':'Ovozli xabar'}</strong>
  </div>
  <p className="record-hint"><Shield size={15}/> Ruxsat faqat yozishni boshlaganda so‘raladi. Yozuvni tekshirib, o‘zingiz yuborasiz. 60 soniya · 20 MiB gacha.</p>
  {error&&<p className="error" role="alert">{error}</p>}
  <div className="record-actions"><button className="secondary" onClick={cancel}><X size={17}/>Bekor qilish</button>
  {status==='idle'&&<button className="primary" onClick={begin}>{isVideo?<Video size={17}/>:<Mic size={17}/>}Yozishni boshlash</button>}
  {status==='recording'&&<button className="danger-action" onClick={stop}><Square size={16}/>To‘xtatish</button>}
  {status==='review'&&<><button className="secondary" onClick={begin}><RotateCcw size={16}/>Qayta</button><button className="primary" onClick={send}><Send size={17}/>Yuborish</button></>}</div>
 </div>
}

