// Inserted only by the local server. Keep reports in this page's memory.
{
  const jobs=new Map();
  const panel=$('files-panel'), files=$('files-form'), message=$('response');
  $('menu').querySelector('form').remove();
  $('home').querySelector('h1').textContent='Local workspace';
  $('home').querySelector('.head p').textContent='Rules-based reviews · No AI provider · Reloading clears this tab’s reviews.';
  $('queue').querySelector('.head p').textContent='The 20 most recent reviews in this tab. Reload to clear them.';
  $('priority').setAttribute('aria-label','Filter local reviews');
  $('terms').textContent='Public links contact GitHub or GitLab without credentials. File reviews use only this server. Reports stay in this tab until reload or eviction.';
  $('integrations').querySelector('.head p').textContent='Connections are disabled in the local workspace.';
  $('integrations').querySelector('small').textContent='Use Copy update in a decision brief to share it yourself.';
  $('briefs').querySelector('.head p').textContent='Review customer impact and copy a follow-up for your team.';
  $('local').textContent='Use local files';
  $('local').onclick=()=>{panel.open=true;$('metadata').focus()};
  const style=document.createElement('style');
  style.textContent='[data-do],.handoff,aside [data-nav="integrations"]{display:none!important}#files-form input{display:block;max-width:100%;margin-top:6px}#files-form label{max-width:100%}';
  document.head.append(style);

  async function run(input){
    const submit=files.querySelector('button');
    submit.disabled=true;$('start').disabled=true;
    message.hidden=false;message.textContent=input.url?'Reading the public change…':'Checking local files…';
    try{
      const reply=await fetch('/api/local',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(input)});
      const report=await reply.json();
      if(!reply.ok)throw Error(report.error||'The review failed.');
      // Optional lists in the Go CLI schema can be null.
      for(const key of ['terms','walkthrough','risks','trade_offs','inferred_learning','verification_gaps','checks','findings','checklist','limitations'])report[key]??=[];
      for(const step of report.walkthrough)if(step.code){
        step.code.before??=[];step.code.after??=[];
      }
      const id=crypto.randomUUID();
      const job={id,created:Date.now(),state:'done',title:report.title,url:input.url||'Local files',
        localFile:!input.url,recommendation:report.recommendation.status,report};
      jobs.set(id,job);
      if(jobs.size>20)jobs.delete(jobs.keys().next().value);
      message.hidden=true;
      return job;
    }finally{submit.disabled=false;$('start').disabled=false}
  }
  localClient=async(action,data)=>{
    if(action!=='review')throw Error('Connections are disabled in local mode.');
    if(data.do==='submit')return run({url:data.url});
    if(data.do==='list')return {reviews:[...jobs.values()]};
    if(data.do==='read'&&jobs.has(data.id))return jobs.get(data.id);
    throw Error('Review not found in this tab. Start a new review.');
  };
  files.onsubmit=async e=>{
    e.preventDefault();
    try{
      const metadata=$('metadata').files[0],diff=$('patch').files[0];
      if(metadata.size>5000000||diff.size>5000000)throw Error('Choose files up to 5 MB each.');
      const job=await run({metadata:await metadata.text(),diff:await diff.text()});
      files.reset();location.hash='pr/'+job.id;
    }catch(err){message.hidden=false;message.textContent=err.message}
  };
}
