// Use the original Vercel environment variable names. No secrets are bundled.
const val = k => String(process.env[k] || '').trim();
const isCourses = src => src === 'courses';

export function projectId(){
  const id=val('FIREBASE_PROJECT_ID');
  if(!/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(id))
    throw new Error('Set FIREBASE_PROJECT_ID to the existing SVSP Firebase project ID.');
  return id;
}
export function databaseUrl(src='site'){
  const id=projectId(), site=val('FIREBASE_DATABASE_URL');
  const configured=(isCourses(src)?val('COURSES_DATABASE_URL'):'')||site;
  let u;
  try {u=new URL(configured);}catch {throw new Error('The configured Firebase Realtime Database URL is missing or invalid.');}
  const [instance,...parts]=u.hostname.split('.');
  const domain=parts.join('.');
  const validHost=/^[a-z0-9-]+$/.test(instance)&&(domain==='firebaseio.com'||/^[-a-z0-9]+\.firebasedatabase\.app$/.test(domain));
  if(u.protocol!=='https:'||u.port||u.username||u.password||u.search||u.hash||u.pathname!=='/'||!validHost)
    throw new Error('Use an HTTPS Firebase Realtime Database URL.');
  const expected=id+'-default-rtdb';
  if(instance.endsWith('-default-rtdb')&&instance!==expected)
    throw new Error('The default Firebase database URL belongs to a different project.');
  return u.origin;
}
export function serviceAccountConfig(src='site'){
  const id=projectId();
  databaseUrl(src);
  let raw=(isCourses(src)?val('COURSES_SERVICE_ACCOUNT'):'')||val('FIREBASE_SERVICE_ACCOUNT');
  if(raw[0]!=='{')raw=Buffer.from(raw,'base64').toString('utf8');
  let obj;
  try {obj=JSON.parse(raw);}catch{throw new Error('Set FIREBASE_SERVICE_ACCOUNT to the existing SVSP service account.');}
  const email=String(obj?.client_email||'');
  const domain=email.includes('@')?email.slice(email.lastIndexOf('@')+1):'';
  const standard=domain===id+'.iam.gserviceaccount.com';
  if((obj?.type&&obj.type!=='service_account')||
      (obj?.project_id?obj.project_id!==id:!standard)||
      (!standard&&!/^[a-z0-9.-]+\.gserviceaccount\.com$/.test(domain))||
      (domain.endsWith('.iam.gserviceaccount.com')&&!standard)||
      !String(obj?.private_key||'').includes('BEGIN PRIVATE KEY'))
    throw new Error('The Firebase service account must belong to the configured SVSP project.');
  return {...obj,private_key:String(obj.private_key).replace(/\\n/g,'\n')};
}
export function firebaseWebConfig(){
  const id=projectId(), databaseURL=databaseUrl(), authDomain=val('FIREBASE_AUTH_DOMAIN')||id+'.firebaseapp.com';
  const apiKey=val('FIREBASE_API_KEY'), appId=val('FIREBASE_APP_ID'), messagingSenderId=val('FIREBASE_MESSAGING_SENDER_ID'), storageBucket=val('FIREBASE_STORAGE_BUCKET');
  serviceAccountConfig();
  if(!/^[a-z0-9][a-z0-9.-]*\.[a-z]{2,}$/i.test(authDomain)||
      (authDomain.endsWith('.firebaseapp.com')&&authDomain!==id+'.firebaseapp.com')||
      !apiKey||(appId&&!/^1:[0-9]+:web:[a-zA-Z0-9]+$/.test(appId))||
      (appId&&messagingSenderId&&appId.split(':')[1]!==messagingSenderId))
    throw new Error('Use the Firebase web configuration for the existing SVSP project.');
  return {apiKey,authDomain,databaseURL,projectId:id,storageBucket,messagingSenderId,appId};
}
