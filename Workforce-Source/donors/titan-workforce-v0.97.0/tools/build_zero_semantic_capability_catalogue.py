import json, re, hashlib, pathlib
from datetime import datetime, timezone
from collections import Counter, defaultdict
ROOT=pathlib.Path(__file__).resolve().parents[1]
REG=ROOT/'resources/workforce/ecosystem-capability-registry.json'
OUT=ROOT/'resources/workforce/zero-semantic-capability-catalogue.json'
SCHEMA=ROOT/'resources/workforce/zero-semantic-capability-catalogue.schema.json'
reg=json.loads(REG.read_text())

PROVIDER_DOMAIN={
 'crm':'customer_relationships','titan-bookings-quotes':'bookings_quotes','titan-field':'field_operations',
 'titan-people':'people','titan-payroll':'payroll','titan-ledger':'finance_ledger','titan-financial-engine':'financial_intelligence',
 'titan-nexus':'business_intelligence_growth','onboarding-pro':'business_onboarding','titan-reach-pro':'marketing_growth',
 'titan-reach-agent':'marketing_growth','titan-reach-flow':'marketing_growth','titan-reach-campaigns':'marketing_growth',
 'titan-omnichannel':'communications','titan-connect':'integrations','titan-assets':'asset_management','titan-time-attendance':'time_attendance',
 'titan-maps-intelligence':'location_intelligence','titan-ai-vision':'vision_intelligence','titan-ai':'ai_orchestration','titan-ai-core':'ai_core',
 'titan-model-council':'model_governance','titan-governance':'governance','titan-risk-engine':'risk','titan-assurance':'assurance',
 'titan-autonomy':'autonomy','titan-command-bus':'command_execution','titan-signal-engine':'signals','titan-wisdom':'wisdom',
 'titan-knowledge-authority':'knowledge_authority','titan-rewind':'audit_rewind','titan-mcp':'tool_protocol','titan-interaction-engine':'interaction_ui',
 'titan-locker':'secrets_security','titan-shield':'security','titan-trust':'trust','titan-forge':'builder','titan-prime':'platform_core'
}
PROVIDER_LABEL={k: ' '.join(w.upper() if w in {'ai','mcp','crm'} else w.capitalize() for w in k.replace('titan-','').replace('-',' ').split()) for k in PROVIDER_DOMAIN}
PROVIDER_LABEL['crm']='CRM'; PROVIDER_LABEL['onboarding-pro']='Onboarding Pro'; PROVIDER_LABEL['titan-ai']='Titan AI'; PROVIDER_LABEL['titan-ai-core']='Titan AI Core'; PROVIDER_LABEL['titan-nexus']='Titan NEXUS'

ACTION_SYNONYMS={
 'create':['create','add','new','make'], 'read':['read','view','show','get'], 'search':['search','find','look up','locate'],
 'list':['list','show','browse'], 'update':['update','edit','change','modify'], 'delete':['delete','remove'], 'revoke':['revoke','remove','withdraw'],
 'cancel':['cancel','call off'], 'approve':['approve','accept','authorise','authorize'], 'reject':['reject','decline'],
 'prepare':['prepare','draft','get ready'], 'calculate':['calculate','work out','compute'], 'record':['record','log','capture'],
 'capture':['capture','record'], 'send':['send','message','notify'], 'dispatch':['dispatch','assign','send'], 'assign':['assign','allocate'],
 'schedule':['schedule','book','arrange'], 'book':['book','schedule'], 'complete':['complete','finish','close'], 'start':['start','begin'],
 'execute':['execute','run','perform'], 'evaluate':['evaluate','assess','check'], 'assess':['assess','evaluate','check'],
 'compare':['compare','benchmark'], 'report':['report','summarise','summarize'], 'generate':['generate','create','produce'],
 'issue':['issue','create','send'], 'submit':['submit','send'], 'register':['register','add'], 'verify':['verify','check','confirm'],
 'validate':['validate','check'], 'resolve':['resolve','fix','determine'], 'manage':['manage','administer'], 'forecast':['forecast','predict'],
 'import':['import','bring in'], 'export':['export','download'], 'rollback':['rollback','undo','revert'], 'restore':['restore','recover'],
 'refund':['refund','return payment'], 'void':['void','cancel'], 'commit':['commit','finalise','finalize'], 'propose':['propose','suggest','recommend'],
 'recommend':['recommend','suggest'], 'notify':['notify','tell','alert'], 'publish':['publish','post'], 'sync':['sync','synchronise','synchronize'],
 'rotate':['rotate','change'], 'transfer':['transfer','move'], 'return':['return','give back'], 'receive':['receive','accept'],
 'request':['request','ask for'], 'review':['review','inspect','check'], 'toggle':['toggle','switch'], 'provision':['provision','set up'],
}
ACTIONS=set(ACTION_SYNONYMS)
ENTITY_SYNONYMS={
 'customer':['customer','client'], 'customers':['customers','clients'], 'quote':['quote','estimate'], 'quotes':['quotes','estimates'],
 'invoice':['invoice','bill'], 'invoices':['invoices','bills'], 'payment':['payment','money received'], 'payments':['payments','money received'],
 'job':['job','work order'], 'jobs':['jobs','work orders'], 'booking':['booking','appointment'], 'bookings':['bookings','appointments'],
 'employee':['employee','worker','staff member'], 'employees':['employees','workers','staff'], 'staff':['staff','workers','team'],
 'crew':['crew','team','workers'], 'lead':['lead','prospect'], 'leads':['leads','prospects'], 'campaign':['campaign','marketing campaign'],
 'asset':['asset','equipment'], 'assets':['assets','equipment'], 'review':['review','rating'], 'reviews':['reviews','ratings'],
 'location':['location','place'], 'locations':['locations','places'], 'schedule':['schedule','calendar'], 'availability':['availability','free time'],
 'message':['message','communication'], 'messages':['messages','communications'], 'service':['service','offering'], 'services':['services','offerings'],
 'receipt':['receipt','proof of payment'], 'receipts':['receipts','proofs of payment'], 'supplier':['supplier','vendor'], 'vendor':['vendor','supplier'],
 'business':['business','company'], 'company':['company','business'], 'worker':['worker','staff member'], 'workers':['workers','staff'],
}
ACRONYMS={'ai':'AI','api':'API','crm':'CRM','gst':'GST','mcp':'MCP','nps':'NPS','pwa':'PWA','seo':'SEO','sms':'SMS','ui':'UI','ux':'UX','url':'URL','id':'ID','kpi':'KPI'}
NOISE={'titan','v2','v3','v4','core','capability','feature'}
CONSEQUENTIAL={'delete','revoke','cancel','refund','void','rollback','commit','approve','reject','send','dispatch','publish','transfer','rotate'}
FINANCIAL={'payment','payments','invoice','invoices','payroll','ledger','journal','journals','gst','refund','tax','reconciliation','receipts','cost','price','pricing'}
SECURITY={'security','authority','governance','permission','permissions','credential','credentials','secret','secrets','key','keys','token','policy'}
EXTERNAL={'send','publish','campaign','message','messages','email','sms','whatsapp','telegram','outreach'}

def split_id(cid): return [x for x in re.split(r'[._:\-/]+', cid.lower()) if x]
def human_token(t): return ACRONYMS.get(t, t.replace('_',' ').title())
def phrase(tokens): return ' '.join(human_token(t) for t in tokens if t)

def detect_action(parts, mode):
    for t in reversed(parts):
        if t in ACTIONS: return t
    if mode=='read': return 'read'
    if mode=='write': return 'execute'
    return 'access'

def entity_tokens(parts, provider, action):
    pparts=set(split_id(provider)) | {'crm','ai'}
    cleaned=[t for t in parts if t not in pparts and t not in NOISE and t != action and not re.fullmatch(r'v\d+',t)]
    # Remove common technical trailing concepts only if something more specific remains.
    technical={'read','write','feature','api','runtime','boundary','adapter','contract','typed','state'}
    nontech=[t for t in cleaned if t not in technical]
    return nontech or cleaned or [PROVIDER_DOMAIN.get(provider,provider).replace('_',' ')]

def title_for(action, ents):
    ep=phrase(ents)
    if action=='access': return ep
    return f"{human_token(action)} {ep}".strip()

def desc_for(action, ents, provider, mode):
    ep=' '.join(ents).replace('_',' ').strip() or PROVIDER_DOMAIN.get(provider,provider).replace('_',' ')
    pl=PROVIDER_LABEL.get(provider, phrase(split_id(provider)))
    if action in {'read','list','search','report','compare','forecast','review','evaluate','assess','verify','validate'} or mode=='read':
        return f"Retrieve or inspect {ep} information through {pl} without this semantic catalogue granting execution authority."
    if mode=='write':
        verb={'execute':'perform','create':'create','update':'update','record':'record','capture':'capture','prepare':'prepare','send':'send','dispatch':'dispatch','assign':'assign','schedule':'schedule','complete':'complete','cancel':'cancel','approve':'approve','reject':'reject','delete':'delete','revoke':'revoke','submit':'submit','register':'register','generate':'generate','issue':'issue','rollback':'roll back','refund':'refund','void':'void','publish':'publish','transfer':'transfer'}.get(action, action)
        return f"{verb.capitalize()} {ep} through {pl}; provider ownership and fresh governance remain required before any mutation."
    return f"Provide {ep} functionality through {pl} as a discoverable Titan capability; this semantic metadata is descriptive only."

def aliases_for(action, ents, title):
    base=' '.join(ents).replace('_',' ').strip()
    aliases=[]
    def add(x):
        x=' '.join(x.split()).strip().lower()
        if x and x not in aliases: aliases.append(x)
    add(title)
    if base: add(base)
    acts=ACTION_SYNONYMS.get(action,[action])[:4]
    entity_variants=[base]
    for e in ents:
        for s in ENTITY_SYNONYMS.get(e,[]):
            if len(ents)==1: entity_variants.append(s)
            else: entity_variants.append(base.replace(e,s))
    for a in acts:
        for e in entity_variants[:5]:
            if e: add(f"{a} {e}")
    # direct common equivalences
    if 'quote' in ents or 'quotes' in ents:
        for a in acts[:2]: add(f"{a} estimate")
    if 'booking' in ents or 'bookings' in ents or 'schedule' in ents:
        add('book appointment'); add('schedule appointment')
    return aliases[:16]

def entities_for(ents):
    out=[]
    for e in ents:
        if e in ACTIONS or e in {'read','write'}: continue
        if e not in out: out.append(e)
    return out[:8]

def risk_hint(parts, mode, action, provider):
    s=set(parts)
    reasons=[]
    if mode=='read': return {'level':'low','reasons':['read_only_surface'],'source':'derived_semantic_hint','binding':False}
    level='moderate' if mode=='write' else 'low'
    if action in CONSEQUENTIAL:
        level='high'; reasons.append(f'consequential_action:{action}')
    if s & FINANCIAL or provider in {'titan-ledger','titan-payroll','titan-financial-engine'}:
        if mode=='write': level='high'
        reasons.append('financial_domain')
    if s & SECURITY or provider in {'titan-governance','titan-shield','titan-locker','titan-trust'}:
        if mode=='write': level='high'
        reasons.append('security_or_governance_domain')
    if s & EXTERNAL and mode=='write':
        level='high'; reasons.append('external_side_effect_possible')
    if mode=='feature' and not reasons: reasons=['feature_surface']
    if mode=='write' and not reasons: reasons=['write_surface']
    return {'level':level,'reasons':reasons,'source':'derived_semantic_hint','binding':False}

def ui_hint(action, mode):
    if action in {'approve','reject'}: return 'approval'
    if action in {'search','list'}: return 'picker_or_results'
    if action in {'compare'}: return 'comparison'
    if action in {'report','forecast','review','evaluate','assess'} or mode=='read': return 'summary'
    if action in {'send','publish','cancel','delete','revoke','refund','void','commit','transfer'}: return 'confirmation'
    if mode=='write': return 'form_or_action'
    return 'contextual_component'

caps=[]
provider_counts=Counter(); domains=Counter(); actions=Counter(); mode_counts=Counter(); auth_counts=Counter()
for pr in reg['providers']:
    provider=pr['extension']['key']; version=pr['extension'].get('version',''); domain=PROVIDER_DOMAIN.get(provider,provider.replace('titan-','').replace('-','_'))
    for c in pr.get('capabilities',[]):
        cid=c['id']; parts=split_id(cid); action=detect_action(parts,c.get('mode','feature')); ents=entity_tokens(parts,provider,action)
        title=title_for(action,ents); aliases=aliases_for(action,ents,title); entity_list=entities_for(ents)
        search_bits=[title, desc_for(action,ents,provider,c.get('mode','feature')), domain.replace('_',' '), provider.replace('-',' '), cid.replace('.',' ')] + aliases + entity_list + ACTION_SYNONYMS.get(action,[action])
        search_document=' | '.join(dict.fromkeys(x.lower().strip() for x in search_bits if x and x.strip()))
        ex=[]
        if aliases: ex.append(aliases[0].capitalize())
        if len(aliases)>2: ex.append(aliases[2].capitalize())
        rec={
          'id':cid,'provider':provider,'provider_version':version,'domain':domain,
          'title':title,'description':desc_for(action,ents,provider,c.get('mode','feature')),
          'mode':c.get('mode','feature'),'authority':c.get('authority','informational'),
          'action':action,'action_verbs':ACTION_SYNONYMS.get(action,[action]),
          'aliases':aliases,'business_entities':entity_list,'example_utterances':ex[:3],
          'search_document':search_document,
          'parameters':{'required':[],'optional':[],'schema_status':'not_declared_in_source_registry','parameter_discovery_required':c.get('mode')=='write'},
          'schemas':{'input':'unknown','output':'unknown','source':'not_declared_in_source_registry'},
          'effects':{'classification':'read_only' if c.get('mode')=='read' else ('mutation_possible' if c.get('mode')=='write' else 'feature_dependent'),'declared_effects':[],'source':'derived_from_mode_only'},
          'risk_hint':risk_hint(parts,c.get('mode','feature'),action,provider),
          'approval':{'policy':'unknown_until_governance_preflight','source':'not_inferred','binding':False},
          'autonomy':{'eligibility':'unknown_until_autonomy_preflight','source':'not_inferred','binding':False},
          'ui_hint':{'component_family':ui_hint(action,c.get('mode','feature')),'binding':False},
          'relationships':{'related_capabilities':[],'conflicting_capabilities':[],'status':'deferred_to_discovery_pass'},
          'provenance':{
             'authoritative_registry_source':c.get('source'), 'semantic_metadata_source':'deterministic_derivation_from_capability_id_provider_mode_authority',
             'semantic_metadata_authoritative':False,'catalogue_grants_authority':False,'catalogue_can_execute':False
          }
        }
        caps.append(rec); provider_counts[provider]+=1; domains[domain]+=1; actions[action]+=1; mode_counts[c.get('mode','feature')]+=1; auth_counts[c.get('authority','informational')]+=1

caps.sort(key=lambda x:(x['provider'],x['id']))
assert len(caps)==1129 and len({c['id'] for c in caps})==1129
assert all(c['description'] and c['title'] and c['search_document'] for c in caps)
source_sha=hashlib.sha256(REG.read_bytes()).hexdigest()
out={
 'schema_version':'1.0','schema':'titan.zero.semantic-capability-catalogue.v1','generated_at':datetime.now(timezone.utc).isoformat(),
 'organisation_owner':'titan-ai-workforce','tenant_key':'company_id','source_registry_sha256':source_sha,
 'purpose':'Non-authoritative semantic projection of the canonical capability registry for Zero discovery and later embedding/reranking.',
 'safety':{
   'semantic_metadata_is_authoritative':False,'catalogue_grants_authority':False,'catalogue_executes_commands':False,
   'unknown_parameters_are_not_invented':True,'governance_preflight_required_for_execution':True,
   'provider_domain_truth_remains_authoritative':True
 },
 'coverage':{
   'capabilities':len(caps),'unique_capability_ids':len({c['id'] for c in caps}),'providers':len(provider_counts),
   'with_title':sum(bool(c['title']) for c in caps),'with_description':sum(bool(c['description']) for c in caps),
   'with_aliases':sum(bool(c['aliases']) for c in caps),'with_search_document':sum(bool(c['search_document']) for c in caps),
   'parameter_schema_declared':sum(c['parameters']['schema_status']!='not_declared_in_source_registry' for c in caps),
   'parameter_schema_unknown':sum(c['parameters']['schema_status']=='not_declared_in_source_registry' for c in caps)
 },
 'summary':{'provider_counts':dict(sorted(provider_counts.items())),'domain_counts':dict(sorted(domains.items())),'mode_counts':dict(sorted(mode_counts.items())),'authority_counts':dict(sorted(auth_counts.items())),'action_counts':dict(sorted(actions.items()))},
 'capabilities':caps
}
OUT.write_text(json.dumps(out,indent=2,ensure_ascii=False)+"\n")
SCHEMA.write_text(json.dumps({
 '$schema':'https://json-schema.org/draft/2020-12/schema','$id':'titan.zero.semantic-capability-catalogue.schema.v1','type':'object',
 'required':['schema_version','schema','organisation_owner','tenant_key','source_registry_sha256','safety','coverage','capabilities'],
 'properties':{
   'schema_version':{'const':'1.0'},'schema':{'const':'titan.zero.semantic-capability-catalogue.v1'},'organisation_owner':{'const':'titan-ai-workforce'},'tenant_key':{'const':'company_id'},
   'capabilities':{'type':'array','minItems':1129,'items':{'type':'object','required':['id','provider','domain','title','description','mode','authority','action','aliases','business_entities','search_document','parameters','risk_hint','approval','autonomy','provenance']}}
 }
},indent=2)+"\n")
print('wrote',OUT,OUT.stat().st_size,'bytes')
print(json.dumps(out['coverage'],indent=2))
print('top actions',actions.most_common(15))
