import { useEffect, useMemo, useState, type FormEvent } from 'react';
import type { User } from '@supabase/supabase-js';
import { supabase } from './lib/supabase';
import { ArrowLeft, BadgeCheck, Banknote, BriefcaseBusiness, CalendarDays, CheckCircle2, Clock3, Crown, Eye, FileCheck2, FileImage, LockKeyhole, RefreshCw, ShieldCheck, Upload, Wallet } from 'lucide-react';

type Mode = 'premium' | 'verification' | 'visibility' | 'owner';
type Props = { mode: Mode; user: User | null; profile: any; isOwner: boolean; onBack: () => void; onNeedLogin: () => void; onNotice: (message: string) => void };
const money = (n: number) => '₦' + Number(n || 0).toLocaleString('en-NG');
const dateLabel = (v?: string | null) => v ? new Date(v).toLocaleDateString('en-NG', {day:'numeric',month:'short',year:'numeric'}) : '—';
const statusLabel = (s: string) => s.replace(/_/g,' ').replace(/\b\w/g, (x: string) => x.toUpperCase());

export default function AccountServices({ mode, user, profile, isOwner, onBack, onNeedLogin, onNotice }: Props) {
  if (mode === 'owner') return <OwnerDashboard user={user} isOwner={isOwner} onBack={onBack} onNotice={onNotice}/>;
  if (mode === 'premium') return <PremiumPage user={user} profile={profile} onBack={onBack} onNeedLogin={onNeedLogin} onNotice={onNotice}/>;
  if (mode === 'verification') return <VerificationPage user={user} profile={profile} onBack={onBack} onNeedLogin={onNeedLogin} onNotice={onNotice}/>;
  return <VisibilityPage user={user} profile={profile} onBack={onBack} onNeedLogin={onNeedLogin} onNotice={onNotice}/>;
}

function PageHead({eyebrow,title,description,onBack}:{eyebrow:string;title:string;description:string;onBack:()=>void}) {
  return <div className="ac-page-head"><button className="ac-back" onClick={onBack}><ArrowLeft size={17}/> Profile</button><div className="eyebrow">{eyebrow}</div><h1>{title}</h1><p>{description}</p></div>;
}
function LoginPrompt({onNeedLogin}:{onNeedLogin:()=>void}) {
  return <div className="ac-login-prompt"><LockKeyhole size={28}/><h2>Sign in to continue</h2><p>Your membership, payment records and verification applications are connected to your Area Connect account.</p><button className="bluebutton" onClick={onNeedLogin}>Sign in or create account</button></div>;
}

function PremiumPage({user,profile,onBack,onNeedLogin,onNotice}:{user:User|null;profile:any;onBack:()=>void;onNeedLogin:()=>void;onNotice:(s:string)=>void}) {
  const [plan,setPlan]=useState<any>({monthly_price_ngn:2500,annual_price_ngn:25000,promotions_per_month:8});
  const [settings,setSettings]=useState<any>(null),[subscription,setSubscription]=useState<any>(null),[payments,setPayments]=useState<any[]>([]);
  const [period,setPeriod]=useState<'monthly'|'annual'>('monthly');
  const [sender,setSender]=useState(''),[reference,setReference]=useState(''),[note,setNote]=useState(''),[proof,setProof]=useState<File|null>(null);
  const [busy,setBusy]=useState(false),[loading,setLoading]=useState(true);
  const amount=subscription?.status==='pending_payment'?subscription.amount_ngn:(period==='annual'?plan.annual_price_ngn:plan.monthly_price_ngn);
  const subscriptionActive=subscription?.status==='active'&&(!subscription.ends_at||Date.parse(subscription.ends_at)>Date.now());
  const paymentAwaitingReview=!!subscription&&payments.some(p=>p.subscription_id===subscription.id&&p.status==='pending_review');
  async function load(){
    setLoading(true);
    const [p,s]=await Promise.all([
      supabase.from('membership_plans').select('*').eq('plan_code','premium').maybeSingle(),
      supabase.from('platform_payment_settings').select('*').eq('singleton',true).maybeSingle()
    ]);
    if(p.data)setPlan(p.data); if(s.data)setSettings(s.data);
    if(user){
      const [sub,pay]=await Promise.all([
        supabase.from('subscriptions').select('*').eq('user_id',user.id).order('created_at',{ascending:false}).limit(1).maybeSingle(),
        supabase.from('payment_records').select('*').eq('user_id',user.id).order('submitted_at',{ascending:false}).limit(5)
      ]);
      setSubscription(sub.data||null);setPayments(pay.data||[]);
    }
    setLoading(false);
  }
  useEffect(()=>{load();},[user?.id]);
  async function beginPayment(){
    if(!user){onNeedLogin();return;}
    if(!settings?.payment_collection_enabled){onNotice('Area Connect direct payment details are not active yet. You can review the Premium plan, but payment is not being collected.');return;}
    setBusy(true);
    try{
      const {data,error}=await supabase.from('subscriptions').insert({user_id:user.id,plan_code:'premium',billing_period:period,amount_ngn:amount,status:'pending_payment',renewal_opt_in:false}).select('*').single();
      if(error)throw error;
      setSubscription(data);onNotice('Your Premium payment request is ready. Transfer the exact amount and submit the transfer details below.');
    }catch(e:any){onNotice(e.message||'Could not start the subscription request.');}
    finally{setBusy(false);}
  }
  async function submitTransfer(e:FormEvent){
    e.preventDefault();if(!user||!subscription)return;
    if(!sender.trim()||!reference.trim()){onNotice('Enter the sender name and bank transfer reference.');return;}
    if(proof&&(!['image/jpeg','image/png','image/webp','application/pdf'].includes(proof.type)||proof.size>5*1024*1024)){onNotice('Receipt must be a JPG, PNG, WEBP or PDF file no larger than 5 MB.');return;}
    if(paymentAwaitingReview){onNotice('Your transfer is already waiting for owner review. Please do not submit it again.');return;}
    setBusy(true);
    try{
      let path:string|null=null;
      if(proof){
        const ext=proof.name.split('.').pop()?.toLowerCase()||'jpg';
        path=user.id+'/'+crypto.randomUUID()+'.'+ext;
        const {error:uploadError}=await supabase.storage.from('area-connect-payment-proofs').upload(path,proof,{contentType:proof.type,upsert:false});
        if(uploadError)throw uploadError;
      }
      const {error}=await supabase.from('payment_records').insert({user_id:user.id,subscription_id:subscription.id,amount_ngn:amount,sender_name:sender.trim(),transfer_reference:reference.trim(),proof_storage_path:path,member_note:note.trim(),status:'pending_review'});
      if(error)throw error;
      setSender('');setReference('');setNote('');setProof(null);await load();onNotice('Transfer details submitted. Your Premium access will activate after the Area Connect owner confirms the payment.');
    }catch(e:any){onNotice(e.message||'Could not submit the transfer details.');}
    finally{setBusy(false);}
  }
  return <section className="ac-page">
    <PageHead eyebrow="MEMBERSHIP" title="Area Connect Premium" description="Let Area Connect help more people discover your professional services, while you continue using all normal community features." onBack={onBack}/>
    <div className="ac-free-summary"><b>Free membership · ₦0</b><small>Normal posts, GIVE, TAKE, your profile, Explore and community connections remain available without a subscription.</small></div>
    <div className="ac-plan-card">
      <div className="ac-plan-top"><span className="ac-crown"><Crown size={22}/></span><span className="ac-pill">Professional visibility</span></div>
      <h2>Be seen by more people.</h2><p>Area Connect prepares and schedules professional promotional posts using information you approve.</p>
      <div className="ac-price-switch"><button className={period==='monthly'?'selected':''} onClick={()=>setPeriod('monthly')}>Monthly</button><button className={period==='annual'?'selected':''} onClick={()=>setPeriod('annual')}>Annual</button></div>
      <div className="ac-price">{money(amount)} <small>/ {period==='monthly'?'month':'year'}</small></div>
      {period==='annual'&&<div className="ac-saving">Save {money(plan.monthly_price_ngn*12-plan.annual_price_ngn)} compared with monthly billing.</div>}
      <ul className="ac-benefits">
        <li><CheckCircle2/> Eight promotional posts every month</li>
        <li><CheckCircle2/> Professional post writing and presentation</li>
        <li><CheckCircle2/> Scheduled publishing in Explore, clearly labelled as promoted</li>
        <li><CheckCircle2/> Your service area and privacy-approved contact options</li>
        <li><CheckCircle2/> Campaign management and real performance statistics</li>
        <li><CheckCircle2/> Keep using normal posts, GIVE and TAKE</li>
      </ul>
      {subscriptionActive?<div className="ac-success"><CheckCircle2/> Premium active until {dateLabel(subscription.ends_at)}</div>:subscription?.status==='pending_payment'?<div className="ac-pending"><Clock3/> Subscription request awaiting payment confirmation.</div>:<button className="ac-primary" disabled={busy||loading} onClick={beginPayment}>{busy?'Please wait…':settings?.payment_collection_enabled?'Continue to bank transfer':'Preview Premium plan'}</button>}
      {!settings?.payment_collection_enabled&&<p className="ac-muted">Direct payment collection is not active yet. No charge will be made.</p>}
    </div>
    {paymentAwaitingReview&&<div className="ac-panel ac-pending-panel"><h2><Clock3/> Transfer received for review</h2><p>Your transfer details have been submitted. The Area Connect owner will check the Linkshop business account and update your Premium status. Please do not send the payment again or submit another receipt for this request.</p></div>}
    {subscription?.status==='pending_payment'&&settings?.payment_collection_enabled&&!paymentAwaitingReview&&<div className="ac-panel">
      <h2><Banknote/> Pay Linkshop for Area Connect</h2>
      <p>Area Connect is operated by Linkshop. Transfer the exact amount to the Linkshop account shown below; your bank may display Linkshop as the recipient. Area Connect will review the transfer before activating Premium.</p>
      <div className="ac-account-details"><small>{settings.bank_name||settings.provider_name}</small><b>{settings.account_name}</b><strong>{settings.account_number}</strong><p>{settings.payment_instructions}</p></div>
      <form className="ac-form" onSubmit={submitTransfer}>
        <label>Account holder / sender name<input required value={sender} onChange={e=>setSender(e.target.value)} placeholder="Name used for the transfer"/></label>
        <label>Transfer reference<input required value={reference} onChange={e=>setReference(e.target.value)} placeholder="Bank transaction reference"/></label>
        <label>Payment receipt (optional)<input type="file" accept="image/jpeg,image/png,image/webp,application/pdf" onChange={e=>setProof(e.target.files?.[0]||null)}/></label>
        <label>Additional note<textarea value={note} onChange={e=>setNote(e.target.value)} rows={2}/></label>
        <button className="ac-primary" disabled={busy}>{busy?'Submitting…':'Submit transfer for confirmation'}</button>
      </form>
    </div>}
    {payments.length>0&&<div className="ac-panel"><h2>Payment history</h2>{payments.map(p=><div className="ac-list-row" key={p.id}><div><b>{money(p.amount_ngn)}</b><small>{dateLabel(p.submitted_at)} · {p.transfer_reference||'Transfer submitted'}</small></div><span className={'ac-status '+p.status}>{statusLabel(p.status)}</span></div>)}</div>}
    {loading&&<p className="ac-muted">Loading membership details…</p>}
    <p className="ac-note">Premium does not include verification. Your account remains free to use for ordinary posts, GIVE and TAKE if you do not subscribe or when your subscription expires.</p>
  </section>;
}

function VerificationPage({user,profile,onBack,onNeedLogin,onNotice}:{user:User|null;profile:any;onBack:()=>void;onNeedLogin:()=>void;onNotice:(s:string)=>void}) {
  const [kind,setKind]=useState<'individual'|'business'|'professional'>('individual');
  const [legalName,setLegalName]=useState(profile?.display_name||'');
  const [businessName,setBusinessName]=useState(profile?.business_name||'');
  const [note,setNote]=useState('');
  const [file,setFile]=useState<File|null>(null);
  const [applications,setApplications]=useState<any[]>([]);
  const [badge,setBadge]=useState<any>(null);
  const [busy,setBusy]=useState(false);
  async function load(){
    if(!user)return;
    const [a,b]=await Promise.all([
      supabase.from('verification_applications').select('id,verification_type,status,submitted_at,decision_note').eq('user_id',user.id).order('submitted_at',{ascending:false}),
      supabase.from('verified_members').select('verification_type,badge_label,approved_at').eq('user_id',user.id).maybeSingle()
    ]);
    setApplications(a.data||[]);setBadge(b.data||null);
  }
  useEffect(()=>{load();},[user?.id]);
  async function submit(e:FormEvent){
    e.preventDefault();if(!user){onNeedLogin();return;}
    if(!file){onNotice('Please attach the relevant evidence document.');return;}
    setBusy(true);
    try{
      const {data:app,error}=await supabase.from('verification_applications').insert({
        user_id:user.id,verification_type:kind,legal_name:legalName.trim(),
        public_business_name:businessName.trim()||null,application_note:note.trim(),status:'pending'
      }).select('id').single();
      if(error)throw error;
      const ext=file.name.split('.').pop()?.toLowerCase()||'pdf';
      const path=user.id+'/'+app.id+'/'+crypto.randomUUID()+'.'+ext;
      const {error:uploadError}=await supabase.storage.from('area-connect-verification-private').upload(path,file,{contentType:file.type,upsert:false});
      if(uploadError)throw uploadError;
      const {error:docError}=await supabase.from('verification_documents').insert({application_id:app.id,user_id:user.id,document_type:kind,storage_path:path});
      if(docError)throw docError;
      setNote('');setFile(null);await load();onNotice('Your verification application has been submitted for review.');
    }catch(e:any){onNotice(e.message||'Could not submit your verification application.');}
    finally{setBusy(false);}
  }
  return <section className="ac-page">
    <PageHead eyebrow="TRUST & IDENTITY" title="Area Connect Verification" description="Verification is independent of Premium. Paying for Premium never automatically gives a member a verified badge." onBack={onBack}/>
    <div className="ac-panel ac-verification-intro"><div className="ac-verify-icon"><BadgeCheck size={27}/></div><h2>Build confidence and trust</h2><p>Area Connect reviews evidence before issuing a badge. Verification confirms the type of evidence reviewed; it is not a guarantee of service quality or a promise of a transaction.</p><div className="ac-trust-points"><span><ShieldCheck/> Independent review</span><span><LockKeyhole/> Private document storage</span><span><CheckCircle2/> No Premium required</span></div>{badge&&<div className="ac-success"><BadgeCheck/> {badge.badge_label} · {statusLabel(badge.verification_type)} · Approved {dateLabel(badge.approved_at)}</div>}</div>
    {user?<div className="ac-panel"><h2>Apply for verification</h2><form className="ac-form" onSubmit={submit}>
      <label>Verification type<select value={kind} onChange={e=>setKind(e.target.value as any)}><option value="individual">Individual identity</option><option value="business">Registered business</option><option value="professional">Professional qualification</option></select></label>
      <label>Legal name<input required value={legalName} onChange={e=>setLegalName(e.target.value)} placeholder="Name shown on your evidence"/></label>
      {kind!=='individual'&&<label>Business or professional name<input value={businessName} onChange={e=>setBusinessName(e.target.value)} placeholder="Public business / practice name"/></label>}
      <label>Evidence document<input required type="file" accept="image/jpeg,image/png,image/webp,application/pdf" onChange={e=>setFile(e.target.files?.[0]||null)}/><small>Accepted: clear image or PDF. Documents are private and only available to you and authorized reviewers.</small></label>
      <label>Additional information<textarea value={note} onChange={e=>setNote(e.target.value)} rows={3} placeholder="Tell us what the document establishes."/></label>
      <button className="ac-primary" disabled={busy}>{busy?'Submitting…':'Submit verification application'}</button>
    </form></div>:<LoginPrompt onNeedLogin={onNeedLogin}/>}
    {applications.length>0&&<div className="ac-panel"><h2>Your applications</h2>{applications.map(a=><div className="ac-list-row" key={a.id}><div><b>{statusLabel(a.verification_type)}</b><small>{dateLabel(a.submitted_at)}{a.decision_note?' · '+a.decision_note:''}</small></div><span className={'ac-status '+a.status}>{statusLabel(a.status)}</span></div>)}</div>}
  </section>;
}

function VisibilityPage({user,profile,onBack,onNeedLogin,onNotice}:{user:User|null;profile:any;onBack:()=>void;onNeedLogin:()=>void;onNotice:(s:string)=>void}) {
  const [campaign,setCampaign]=useState<any>(null),[analytics,setAnalytics]=useState<any[]>([]);
  const [title,setTitle]=useState(profile?.roles?.[0]||''),[description,setDescription]=useState(profile?.offer_summary||''),[area,setArea]=useState(profile?.town||'');
  const [busy,setBusy]=useState(false);
  async function load(){
    if(!user)return;
    const [c,a]=await Promise.all([
      supabase.from('premium_campaigns').select('*').eq('user_id',user.id).order('created_at',{ascending:false}).limit(1).maybeSingle(),
      supabase.from('promotion_analytics').select('event_type,event_count,event_date').eq('user_id',user.id)
    ]);
    setCampaign(c.data||null);setAnalytics(a.data||[]);
    if(c.data){setTitle(c.data.professional_title||'');setDescription(c.data.service_description||'');setArea(c.data.service_area||'');}
  }
  useEffect(()=>{load();},[user?.id]);
  const totals=useMemo(()=>analytics.reduce((a,x)=>{a[x.event_type]=(a[x.event_type]||0)+Number(x.event_count||0);return a;},{} as Record<string,number>),[analytics]);
  async function save(e:FormEvent){
    e.preventDefault();if(!user){onNeedLogin();return;}setBusy(true);
    try{
      const payload={user_id:user.id,status:'draft',professional_title:title.trim(),service_description:description.trim(),service_area:area.trim(),monthly_post_limit:8};
      const result=campaign?await supabase.from('premium_campaigns').update(payload).eq('id',campaign.id).select('*').single():await supabase.from('premium_campaigns').insert(payload).select('*').single();
      if(result.error)throw result.error;setCampaign(result.data);onNotice('Your professional visibility details have been saved as a draft. They will not publish until Premium is active and the campaign is approved.');
    }catch(e:any){onNotice(e.message||'Could not save your visibility details.');}
    finally{setBusy(false);}
  }
  return <section className="ac-page">
    <PageHead eyebrow="PROFESSIONAL VISIBILITY" title="My Visibility" description="Prepare your professional information for Area Connect promotions and review real campaign activity once publishing is activated." onBack={onBack}/>
    {!user?<LoginPrompt onNeedLogin={onNeedLogin}/>:<>
      <div className="ac-stats-grid">
        <div><Eye/><b>{totals.impression||0}</b><small>Promotional views</small></div>
        <div><BriefcaseBusiness/><b>{totals.profile_visit||0}</b><small>Profile visits</small></div>
        <div><FileCheck2/><b>{totals.message_enquiry||0}</b><small>Enquiries</small></div>
        <div><Wallet/><b>{totals.contact_action||0}</b><small>Contact actions</small></div>
      </div>
      <div className="ac-panel"><div className="ac-panel-title"><h2>Professional promotion details</h2><span className="ac-status">{campaign?statusLabel(campaign.status):'Not prepared'}</span></div><p>Review and approve your information before any promotional post is published.</p><form className="ac-form" onSubmit={save}>
        <label>What professional service do you offer?<input required value={title} onChange={e=>setTitle(e.target.value)} placeholder="e.g. Plumbing services"/></label>
        <label>Describe your services<textarea required rows={4} value={description} onChange={e=>setDescription(e.target.value)} placeholder="Describe your work, experience and services."/></label>
        <label>Service area<input required value={area} onChange={e=>setArea(e.target.value)} placeholder="Town, city or service area"/></label>
        <div className="ac-muted">The initial Premium package includes up to eight promotional posts per month. No promotions are published from this draft.</div>
        <button className="ac-primary" disabled={busy}>{busy?'Saving…':'Save professional details'}</button>
      </form></div>
    </>}
  </section>;
}

function OwnerDashboard({user,isOwner,onBack,onNotice}:{user:User|null;isOwner:boolean;onBack:()=>void;onNotice:(s:string)=>void}) {
  const [tab,setTab]=useState<'overview'|'payments'|'subscriptions'|'verification'|'plans'|'account'|'support'>('overview');
  const [settings,setSettings]=useState<any>({provider_name:'OPay',bank_name:'',account_name:'',account_number:'',payment_instructions:'',payment_collection_enabled:false});
  const [monthly,setMonthly]=useState('2500'),[annual,setAnnual]=useState('25000');
  const [payments,setPayments]=useState<any[]>([]),[apps,setApps]=useState<any[]>([]),[subs,setSubs]=useState<any[]>([]),[documents,setDocuments]=useState<any[]>([]),[supportMessages,setSupportMessages]=useState<any[]>([]);
  const [counts,setCounts]=useState({members:0,active:0,pending:0,verified:0}),[busy,setBusy]=useState(false),[loading,setLoading]=useState(true);
  async function load(){
    if(!user||!isOwner){setLoading(false);return;}setLoading(true);
    const [s,p,a,pl,sub,verified,docs,support]=await Promise.all([
      supabase.from('platform_payment_settings').select('*').eq('singleton',true).maybeSingle(),
      supabase.from('payment_records').select('*').order('submitted_at',{ascending:false}).limit(50),
      supabase.from('verification_applications').select('*').order('submitted_at',{ascending:false}).limit(50),
      supabase.from('membership_plans').select('*').eq('plan_code','premium').maybeSingle(),
      supabase.from('subscriptions').select('*').order('created_at',{ascending:false}).limit(100),
      supabase.from('verified_members').select('user_id',{count:'exact',head:true}),
      supabase.from('verification_documents').select('*').order('uploaded_at',{ascending:false}),
      supabase.from('area_connect_support_messages').select('*').order('created_at',{ascending:false}).limit(100)
    ]);
    if(s.data)setSettings(s.data);setPayments(p.data||[]);setApps(a.data||[]);setSubs(sub.data||[]);setDocuments(docs.data||[]);setSupportMessages(support.data||[]);
    if(pl.data){setMonthly(String(pl.data.monthly_price_ngn));setAnnual(String(pl.data.annual_price_ngn));}
    const [membersCount,activeCount,pendingCount]=await Promise.all([
      supabase.from('got_profiles').select('user_id',{count:'exact',head:true}),
      supabase.from('subscriptions').select('id',{count:'exact',head:true}).eq('status','active').gt('ends_at',new Date().toISOString()),
      supabase.from('payment_records').select('id',{count:'exact',head:true}).eq('status','pending_review')
    ]);
    setCounts({members:membersCount.count||0,active:activeCount.count||0,pending:pendingCount.count||0,verified:verified.count||0});
    setLoading(false);
  }
  useEffect(()=>{load();},[user?.id,isOwner]);
  async function saveAccount(e:FormEvent){
    e.preventDefault();if(!user)return;
    const enabled=!!settings.payment_collection_enabled;
    if(enabled&&(!settings.provider_name||!settings.bank_name?.trim()||!settings.account_name?.trim()||!/^\d{10}$/.test(settings.account_number||''))){
      onNotice('Enter the provider, bank name, account name and valid 10-digit account number before enabling payments.');return;
    }
    setBusy(true);
    const {error}=await supabase.from('platform_payment_settings').update({...settings,payment_collection_enabled:enabled,updated_at:new Date().toISOString()}).eq('singleton',true);
    setBusy(false);if(error)onNotice(error.message);else onNotice(enabled?'Business account details saved. Direct payments are now visible to members.':'Business account details saved. Payment collection remains off.');
    await load();
  }
  async function savePrices(e:FormEvent){
    e.preventDefault();setBusy(true);
    const {error}=await supabase.from('membership_plans').update({monthly_price_ngn:Number(monthly),annual_price_ngn:Number(annual),promotions_per_month:8,updated_at:new Date().toISOString()}).eq('plan_code','premium');
    setBusy(false);if(error)onNotice(error.message);else onNotice('Premium prices updated.');await load();
  }
  async function reviewPayment(id:string,decision:'confirmed'|'rejected'){
    const note=decision==='confirmed'?'Payment checked and confirmed in the Linkshop business account for Area Connect.':'Payment could not be verified.';
    setBusy(true);const {error}=await supabase.rpc('review_area_connect_payment',{p_payment_id:id,p_decision:decision,p_admin_note:note});
    setBusy(false);if(error)onNotice(error.message);else{onNotice(decision==='confirmed'?'Payment confirmed and Premium activated.':'Payment rejected.');await load();}
  }
  async function reviewVerification(id:string,decision:'approved'|'rejected'|'needs_information'){
    setBusy(true);const {error}=await supabase.rpc('review_area_connect_verification',{p_application_id:id,p_decision:decision,p_review_note:decision==='approved'?'Evidence reviewed and approved.':decision==='rejected'?'Evidence did not meet verification requirements.':'Please provide additional information.'});
    setBusy(false);if(error)onNotice(error.message);else{onNotice(decision==='approved'?'Verification approved and badge issued.':'Verification application updated.');await load();}
  }
  async function openProof(path:string){
    const {data,error}=await supabase.storage.from('area-connect-payment-proofs').createSignedUrl(path,60);
    if(error)onNotice(error.message);else if(data?.signedUrl)window.open(data.signedUrl,'_blank','noopener,noreferrer');
  }
  async function openEvidence(path:string){const {data,error}=await supabase.storage.from('area-connect-verification-private').createSignedUrl(path,60);if(error)onNotice(error.message);else if(data?.signedUrl)window.open(data.signedUrl,'_blank','noopener,noreferrer');}
  async function updateSupportStatus(id:string,status:'read'|'closed'){setBusy(true);const {error}=await supabase.from('area_connect_support_messages').update({status,updated_at:new Date().toISOString()}).eq('id',id);setBusy(false);if(error)onNotice(error.message);else{onNotice(status==='closed'?'Support message closed.':'Message marked as read.');await load();}}
  async function setSubscriptionStatus(id:string,status:'cancelled'|'expired'){setBusy(true);const {error}=await supabase.from('subscriptions').update({status,updated_at:new Date().toISOString()}).eq('id',id);setBusy(false);if(error)onNotice(error.message);else{onNotice('Subscription status updated.');await load();}}
  if(!user)return <section className="ac-page"><PageHead eyebrow="OWNER ACCESS" title="Owner dashboard" description="Private platform management." onBack={onBack}/><LoginPrompt onNeedLogin={()=>onNotice('Sign in with the registered owner email to continue.')}/></section>;
  if(!isOwner)return <section className="ac-page"><PageHead eyebrow="RESTRICTED AREA" title="Owner dashboard" description="This area is available only to the authorized Area Connect owner account." onBack={onBack}/><div className="ac-panel"><LockKeyhole/><h2>Owner access only</h2><p>Sign in using the verified email authorized for platform ownership. No other member can open this dashboard.</p></div></section>;
  return <section className="ac-page ac-owner-page">
    <PageHead eyebrow="LINKSHOP · AREA CONNECT" title="Owner dashboard" description="Manage membership, direct payments, verification and professional visibility." onBack={onBack}/>
    <div className="ac-owner-tabs">{(['overview','payments','subscriptions','verification','plans','account','support'] as const).map(t=><button key={t} className={tab===t?'active':''} onClick={()=>setTab(t)}>{t==='account'?'Business account':t==='support'?'Contact Us'+(supportMessages.filter(m=>m.status==='new').length?' ('+supportMessages.filter(m=>m.status==='new').length+')':''):statusLabel(t)}</button>)}</div>
    {tab==='overview'&&<><div className="ac-stats-grid ac-admin-stats">
      <div><BriefcaseBusiness/><b>{counts.members}</b><small>Members</small></div><div><Crown/><b>{counts.active}</b><small>Active Premium</small></div><div><Banknote/><b>{counts.pending}</b><small>Payments to review</small></div><div><BadgeCheck/><b>{counts.verified}</b><small>Verified members</small></div>
    </div><div className="ac-panel"><h2>Needs your attention</h2><div className="ac-list-row"><span>Pending payment confirmations</span><b>{counts.pending}</b></div><div className="ac-list-row"><span>Verification applications awaiting review</span><b>{apps.filter(a=>['pending','under_review','needs_information'].includes(a.status)).length}</b></div><div className="ac-list-row"><span>Payment collection</span><span className={'ac-status '+(settings.payment_collection_enabled?'active':'pending')}>{settings.payment_collection_enabled?'Enabled':'Disabled'}</span></div></div></>}
    {tab==='support'&&<div className="ac-panel"><h2>Contact Us messages</h2><p>Messages submitted through the public Contact Us form. Only the authorized owner can view these messages.</p>{supportMessages.length?supportMessages.map(m=><div className="ac-admin-item" key={m.id}><div><b>{m.sender_name?.trim()||'Visitor'} · {dateLabel(m.created_at)}</b><small>{m.sender_email||'No reply email supplied'}</small><p className="ac-support-message">{m.message}</p></div><span className={'ac-status '+m.status}>{statusLabel(m.status)}</span><div className="ac-admin-actions">{m.sender_email&&<a className="ac-small-button" href={'mailto:'+m.sender_email+'?subject='+encodeURIComponent('Area Connect support')}>Reply by email</a>}{m.status==='new'&&<button disabled={busy} onClick={()=>updateSupportStatus(m.id,'read')}>Mark as read</button>}{m.status!=='closed'&&<button disabled={busy} onClick={()=>updateSupportStatus(m.id,'closed')}>Close message</button>}</div></div>):<p className="ac-muted">No messages yet. New Contact Us messages will appear here.</p>}</div>}
    {tab==='payments'&&<div className="ac-panel"><h2>Payment review</h2>{payments.length?payments.map(p=><div className="ac-admin-item" key={p.id}><div><b>{money(p.amount_ngn)} · {p.sender_name}</b><small>{p.transfer_reference||'No reference'} · {dateLabel(p.submitted_at)}</small><small>Member ID: {p.user_id}</small></div><span className={'ac-status '+p.status}>{statusLabel(p.status)}</span>{p.proof_storage_path&&<button className="ac-small-button" onClick={()=>openProof(p.proof_storage_path)}><FileImage size={14}/> View receipt</button>}{p.status==='pending_review'&&<div className="ac-admin-actions"><button disabled={busy} onClick={()=>reviewPayment(p.id,'confirmed')}>Confirm payment</button><button disabled={busy} onClick={()=>reviewPayment(p.id,'rejected')}>Reject</button></div>}</div>):<p className="ac-muted">No payment submissions yet.</p>}</div>}
    {tab==='subscriptions'&&<div className="ac-panel"><h2>Member subscriptions</h2>{subs.length?subs.map(s=><div className="ac-admin-item" key={s.id}><div><b>{s.plan_code.toUpperCase()} · {s.billing_period} · {money(s.amount_ngn)}</b><small>{dateLabel(s.created_at)} · Member ID: {s.user_id}</small><small>{s.starts_at?'Started '+dateLabel(s.starts_at):'Not activated'}{s.ends_at?' · Ends '+dateLabel(s.ends_at):''}</small></div><span className={'ac-status '+s.status}>{s.status==='active'&&s.ends_at&&Date.parse(s.ends_at)<=Date.now()?'Expired':statusLabel(s.status)}</span>{s.status==='active'&&<div className="ac-admin-actions"><button disabled={busy} onClick={()=>setSubscriptionStatus(s.id,'expired')}>End subscription</button><button disabled={busy} onClick={()=>setSubscriptionStatus(s.id,'cancelled')}>Cancel now</button></div>}</div>):<p className="ac-muted">No subscription records yet.</p>}</div>}
    {tab==='verification'&&<div className="ac-panel"><h2>Verification applications</h2>{apps.length?apps.map(a=><div className="ac-admin-item" key={a.id}><div><b>{statusLabel(a.verification_type)} · {a.legal_name}</b><small>{a.public_business_name||'Individual applicant'} · {dateLabel(a.submitted_at)}</small><small>Member ID: {a.user_id}</small></div><span className={'ac-status '+a.status}>{statusLabel(a.status)}</span>{documents.filter(d=>d.application_id===a.id).map(d=><button className="ac-small-button" key={d.id} onClick={()=>openEvidence(d.storage_path)}><FileImage size={14}/> View evidence</button>)}{a.status==='pending'||a.status==='under_review'||a.status==='needs_information'?<div className="ac-admin-actions"><button disabled={busy} onClick={()=>reviewVerification(a.id,'approved')}>Approve & badge</button><button disabled={busy} onClick={()=>reviewVerification(a.id,'needs_information')}>Request info</button><button disabled={busy} onClick={()=>reviewVerification(a.id,'rejected')}>Reject</button></div>:null}</div>):<p className="ac-muted">No verification applications yet.</p>}</div>}
    {tab==='plans'&&<div className="ac-panel"><h2>Premium plan settings</h2><p>Initial agreed package: eight promotional posts each month. Changes here affect future subscription requests.</p><form className="ac-form" onSubmit={savePrices}><label>Monthly price (₦)<input type="number" min="0" step="100" required value={monthly} onChange={e=>setMonthly(e.target.value)}/></label><label>Annual price (₦)<input type="number" min="0" step="100" required value={annual} onChange={e=>setAnnual(e.target.value)}/></label><div className="ac-fixed-benefit"><CalendarDays/> 8 professional promotional posts per month</div><button className="ac-primary" disabled={busy}>Save Premium prices</button></form></div>}
    {tab==='account'&&<div className="ac-panel"><h2>Linkshop business account for Area Connect</h2><p>Use the existing Linkshop Moniepoint business account for Area Connect Premium. Members select a plan, transfer the exact amount, and submit the bank reference and optional receipt. You must verify the money in the business account and confirm it here before Premium activates. This is a manual bank-transfer flow, not an automatic card or Flutterwave checkout.</p><form className="ac-form" onSubmit={saveAccount}>
      <label>Account provider<select value={settings.provider_name||'OPay'} onChange={e=>setSettings({...settings,provider_name:e.target.value})}><option value="OPay">OPay</option><option value="Moniepoint">Moniepoint</option><option value="MoneyPoint">MoneyPoint (legacy)</option></select></label>
      <label>Bank name<input required value={settings.bank_name||''} onChange={e=>setSettings({...settings,bank_name:e.target.value})} placeholder="Bank / provider name"/></label>
      <label>Exact Linkshop account holder name<input required value={settings.account_name||''} onChange={e=>setSettings({...settings,account_name:e.target.value})} placeholder="Exact Linkshop account holder name"/></label>
      <label>Account number<input required inputMode="numeric" maxLength={10} value={settings.account_number||''} onChange={e=>setSettings({...settings,account_number:e.target.value.replace(/\D/g,'')})} placeholder="10-digit account number"/></label>
      <label>Payment instructions<textarea rows={3} value={settings.payment_instructions||''} onChange={e=>setSettings({...settings,payment_instructions:e.target.value})} placeholder="Instructions shown to members"/></label>
      <label className="ac-toggle"><input type="checkbox" checked={!!settings.payment_collection_enabled} onChange={e=>setSettings({...settings,payment_collection_enabled:e.target.checked})}/> Enable direct payments for members</label>
      <p className="ac-muted">Keep this off while testing. When enabled, members can see the Linkshop account details and submit transfers. A transfer receipt never activates Premium by itself; only your owner confirmation does.</p>
      <button className="ac-primary" disabled={busy}>Save business account settings</button>
    </form></div>}
    {loading&&<p className="ac-muted">Loading owner records…</p>}
    <div className="ac-owner-footer"><LockKeyhole size={14}/> Private owner controls · Payment approval and badge decisions are recorded in the admin audit log.</div>
  </section>;
}
