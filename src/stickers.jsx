import React,{useState} from 'react';
const sets=[
 {name:'Kayfiyat',items:['😀','😎','😂','🤣','🥹','😍','🥰','🤩','😇','🤔','😴','🤯','😱','😤','😭','😅']},
 {name:'Reaksiya',items:['👍','👎','👏','🙌','✌️','🤝','💪','🫶','💯','✅','❌','🤟','🙈','👀','🙏','🫡']},
 {name:'Bayram',items:['🎉','🥳','🎂','🎁','🎈','✨','🏆','🥇','🌟','🔥','💎','🎊','🎆','🪩','🎯','🚀']},
 {name:'Hayvonlar',items:['🐱','🐶','🦊','🐻','🐼','🐨','🐸','🐵','🦁','🐯','🐰','🐧','🦉','🐝','🐢','🦋']},
 {name:'Yuraklar',items:['❤️','💚','💙','💜','💛','🧡','🩷','🩵','🤍','💖','💕','💘','💝','💗','💓','❣️']},
 {name:'EGO',items:['⚡','🛡️','🌐','📎','💬','🎮','🤖','👾','💻','📱','🔐','🛰️','☕','🌙','☀️','🌈']}
];
export const stickerList=sets.flatMap((set,i)=>set.items.map((emoji,j)=>({id:i+'-'+j,emoji,category:i})));
const lookup=new Map(stickerList.map(s=>[s.id,s]));
export const stickerBody=id=>'[[sticker:'+id+']]';
export function getSticker(body){const match=/^\[\[sticker:(\d+-\d+)\]\]$/.exec(body||'');return match?lookup.get(match[1]):null}
export function Sticker({sticker:s}){return <div className={'sticker sticker-'+s.category} role="img" aria-label={'Stiker '+s.emoji}><span>{s.emoji}</span><i/></div>}
export default function StickerPicker({onChoose,onClose}){const [tab,setTab]=useState(0);return <div className="sticker-picker"><div className="sticker-heading"><b>Stikerlar · {stickerList.length}</b><button className="link" onClick={onClose}>Yopish</button></div><div className="sticker-tabs">{sets.map((s,i)=><button key={s.name} aria-pressed={tab===i} className={tab===i?'active':''} onClick={()=>setTab(i)}>{s.name}</button>)}</div><div className="sticker-grid">{stickerList.filter(s=>s.category===tab).map(s=><button key={s.id} aria-label={'Stiker '+s.emoji} title={s.emoji} onClick={()=>onChoose(s.id)}><Sticker sticker={s}/></button>)}</div></div>}

