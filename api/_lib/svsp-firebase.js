// This deployment must use a dedicated Swami Vivekananda Study Point Firebase project.
const val = k => String(process.env['SVSP_'+k] || '').trim();
export function projectId(){
  const id=val('FIREBASE_PROJECT_ID');
  if(!/^svsp-[a-z0-9][a-z0-9-]{0,23}[a-z0-9]$/.test(id))
    throw new Error('Set SVSP_FIREBASE_PROJECT_ID to a new project ID starting with svsp-.');
  return id;
}
export function databaseUrl(){
  const id=projectId(),configured=val('FIREBASE_DATABASE_URL');
  let u;
  try { u=new URL(configured); } catch {throw new Error('Set the new SVSP Realtime Database URL.');}
  const host=u.hostname.split('.');
  const names=[id,id+'-default-rtdb'];
  const g=host.slice(1).join('.');
  const googleDomain=g==='firebaseio.com'||/^[-a-z0-9]+\.firebasedatabase\.app$/.test(g);
  if(u.protocol!=='https:'||u.port||u.username||u.password||u.search||u.hash||u.pathname!=='/'||!names.includes(host[0])||!googleDomain)
    throw new Error('Firebase database URL must be the default instance of the dedicated SVSP project.');
  return u.origin;
}
export function serviceAccountConfig(){
  const id=projectId(); databaseUrl();
  let raw=val('FIREBASE_SERVICE_ACCOUNT');
  if(raw[0]!=='{') raw=Buffer.from(raw,'base64').toString('utf8');
  let obj;
  try { obj=JSON.parse(raw); } catch {throw new Error('Set the new SVSP Firebase service account.');}
  if(obj?.type!=='service_account'||obj.project_id!==id||!String(obj.client_email||'').endsWith('@'+id+'.iam.gserviceaccount.com')||!String(obj.private_key||'').includes('BEGIN PRIVATE KEY'))
    throw new Error('Firebase service account must belong to the dedicated SVSP project.');
  return {...obj,private_key:String(obj.private_key).replace(/\\n/g,'\n')};
}
export function firebaseWebConfig(){
  const id=projectId(), databaseURL=databaseUrl(), authDomain=val('FIREBASE_AUTH_DOMAIN')||id+'.firebaseapp.com';
  const apiKey=val('FIREBASE_API_KEY'), appId=val('FIREBASE_APP_ID'), messagingSenderId=val('FIREBASE_MESSAGING_SENDER_ID'), storageBucket=val('FIREBASE_STORAGE_BUCKET');
  serviceAccountConfig();
  if(authDomain!==id+'.firebaseapp.com'||!apiKey||!/^1:[0-9]+:web:[a-zA-Z0-9]+$/.test(appId)||appId.split(':')[1]!==messagingSenderId||
      (storageBucket&&storageBucket!==id+'.appspot.com'&&storageBucket!==id+'.firebasestorage.app'))
    throw new Error('Use the web configuration of the dedicated SVSP Firebase project.');
  return {apiKey,authDomain,databaseURL,projectId:id,storageBucket,messagingSenderId,appId};
}
