// Only provider and model names survive a reload. Credentials stay in memory.
let engine={provider:'codex',model:''}
const providers={codex:'Codex · ChatGPT 登录',openai:'OpenAI API',anthropic:'Claude API',deepseek:'DeepSeek API',gemini:'Gemini API',ollama:'Ollama · 本机',custom:'自定义兼容 API',web:'ChatGPT 网页 · 手动'}
try{
 const {provider,model}=JSON.parse(sessionStorage.getItem('notebook-model')||'{}')
 if(hasBridge&&Object.hasOwn(providers,provider)&&typeof model==='string'){
  engine={provider,model};forceManual=provider==='web'
 }
}catch{}
function engineName(e=engine){
 if(e.provider==='web')return 'ChatGPT 网页'
 return ({codex:'Codex',openai:'OpenAI',anthropic:'Claude',deepseek:'DeepSeek',gemini:'Gemini',ollama:'Ollama',custom:'兼容 API'})[e.provider]||'模型'
}
function engineLabel(e=engine){return engineName(e)+(e.model?' · '+e.model:'')}
function modelCost(e=engine){
 if(e.provider==='web')return '网页手动发送'
 if(e.provider==='codex')return '使用 ChatGPT 账号的 Codex 额度'
 if(e.provider==='ollama')return '使用本机 Ollama 服务'
 return engineName(e)+' API 单独计费'
}
function engineOK(){
 return !manualMode()&&(engine.provider==='codex'?connection.ready:!!engine.model&&!!connection.providers?.[engine.provider]&&!!(connection.providers[engine.provider].configured||engine.key))
}
async function modelRequest(req){
 if(!engineOK()&&!await ensureReady())throw Error('请先在模型设置中完成连接。')
 if(engine.provider!=='codex'&&!connection.providers?.[engine.provider])throw Error('模型服务不可用，未切换到其他服务。')
 req.modelLabel=engineLabel()
 return post('ask',{id:req.id,prompt:req.prompt,engine:{...engine}})
}
async function ensureReady(){
 if(!hasBridge||manualMode())return false
 if(!connection.token||!engineOK())await checkStatus()
 return engineOK()
}
function account(){
 if(hasBridge&&connection.checking){
  return dialog('模型与连接','<div id="connectingProviders" class="row" role="status">'+I('LoaderCircle',18,'spin')+'正在读取本机模型服务…</div>',btn('取消','close'))
 }
 const choices=hasBridge?Object.fromEntries(Object.entries(providers).filter(([k])=>['codex','web'].includes(k)||connection.providers?.[k])):{web:providers.web}
 dialog('模型与连接',`<div class="form">
 ${field('生成服务',select('engineChoice',choices,manualMode()?'web':engine.provider))}
 <div class="form" id="providerOptions"></div>
 <p class="hint">此标签页中的问答、自动精读、工作室和可选的 AI 总结都使用这里选定的模型。切换服务后，下次生成会把相关资料和对话发给所选服务。不会自动切换供应商。</p>
 <p class="hint danger" id="modelError" role="alert"></p></div>`,btn('取消','close')+btn('使用此服务','applyModel','Check','primary'))
 const choice=$('engineChoice')
 const error=msg=>{if($('engineChoice')===choice)$('modelError').textContent=msg}
 function fields(){
  const k=choice.value,old=k===engine.provider,api=connection.providers?.[k]
  const host=api?.host||'',local=k==='ollama',isCodex=k==='codex',isWeb=k==='web'
  error('')
  $('providerOptions').innerHTML=(isCodex?`<div class="callout row"><span class="dot ${connection.ready?'ok':''}"></span>${esc(connection.reason||'正在检查登录状态')}</div>
   <div class="row wrap">${connection.canLogin?btn('登录 ChatGPT','login','LogIn'):''}${btn('刷新连接','reconnect','RefreshCw')}${link('查看用量','https://chatgpt.com/codex/settings/usage')}</div>
   <p class="hint">使用本机 Codex CLI 和 ChatGPT 账号。只用订阅内的 Codex 登录方式，账号的额外用量设置仍然有效。</p>`:
  isWeb?`<p class="callout">${hasBridge?'在 ChatGPT 网页手动发送问题与片段，粘贴回复后继续学习。':'独立 HTML 可手动复制提问到 ChatGPT 网页。双击「启动笔记本.command」后可在网站内选择 Codex 或 API，并直接写入 Obsidian。'}</p>${hasBridge?'':link('打开已启动的本机服务','http://127.0.0.1:52649/')}`:
  `<p class="callout">${esc(host)}<br>${local?'请先启动 Ollama，选择已在本机安装的模型。':'API 由该服务商单独计费，与 ChatGPT 订阅分开。'}</p>
   ${!local?field('API Key',`<input id="apiKey" type="password" maxlength="4096" spellcheck="false" autocapitalize="off" autocomplete="off" placeholder="${old&&engine.key?'保留当前标签页的密钥':api?.configured?'本机已配置，留空使用环境变量':'粘贴该服务的密钥'}">`)+'<p class="hint">输入的密钥仅在当前标签页内存中使用，经本机服务转发。刷新页面后清除，不写进笔记或备份。</p>':''}`)+(
   isWeb?'':`<div class="form"><div class="row fieldRow"><div class="flexField">${field(isCodex?'Codex 模型 ID（可选）':'模型 ID',input('modelId',old?engine.model:'',isCodex?'留空使用 Codex 默认模型':'选择模型或输入 ID',190))}</div>${btn('获取列表','getModels','RefreshCw')}</div><div id="modelList" hidden></div></div>`)
 }
 choice.onchange=fields;fields()
 function value(list=false){
  const provider=choice.value,model=list?'':txt($('modelId')?.value)
  const key=txt($('apiKey')?.value)||(provider===engine.provider?engine.key:'')
  if(model&&!/^[a-zA-Z0-9_][a-zA-Z0-9_./:+@-]{0,189}$/.test(model))throw Error('请输入模型名称，不要输入网址。')
  if(!['codex','web'].includes(provider)){
   if(!key&&!connection.providers?.[provider]?.configured)throw Error('请先填写该服务商的 API Key。')
   if(!model&&!list)throw Error('请指定要使用的模型。')
  }
  return {provider,model,...(key?{key}:{})}
 }
 actions.getModels=async(_,button)=>{
  const box=$('modelList')
  try{
   error('');button.disabled=true;button.textContent='正在读取…'
   const requested=value(true)
   const {models}=await post('models',requested)
   if(!box.isConnected||choice.value!==requested.provider)return
   if(!models?.length)throw Error('未发现可用模型，请手动输入 ID。')
   box.hidden=false;box.innerHTML=select('modelSelect',Object.fromEntries([['','从 '+models.length+' 个模型中选择'],...models.map(m=>[m,m])]),'')+ '<p class="hint">'+(choice.value==='codex'?'这是本机 Codex 内置的模型列表，账号可用范围以实测为准。留空使用默认模型。':'列表来自所选服务，可能含非对话模型。请选择支持文本生成的模型。')+'</p>'
   $('modelSelect').onchange=e=>{$('modelId').value=e.target.value}
  }catch(e){error(e.message)}finally{button.disabled=false;button.textContent='获取列表'}
 }
 actions.applyModel=()=>{
  if(job||readingBusy)return error('请先等待生成结束或停止当前任务。')
  try{
   const next=value()
   engine=next;forceManual=next.provider==='web'
   try{sessionStorage.setItem('notebook-model',JSON.stringify({provider:engine.provider,model:engine.model}))}catch{}
   if($('apiKey'))$('apiKey').value=''
   close();updateComposer();drawAutoControl();toast('已选择 '+engineLabel()+' · '+modelCost())
  }catch(e){error(e.message)}
 }
}
