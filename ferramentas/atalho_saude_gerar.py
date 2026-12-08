# Gera o Atalho "JARVIS Saude" do iPhone (passos, sono, FC em repouso, energia -> funcao jarvis-saude). Assinar: cp saida.plist x.shortcut; shortcuts sign --mode anyone --input x.shortcut --output "JARVIS Saude.shortcut".
# ATENCAO: se um tipo nao tiver amostras (ex.: sono/FC sem Apple Watch) o Atalho para com erro; deixe so os tipos que existem (teste de 08/12: so passos).

import plistlib, uuid
U=lambda: str(uuid.uuid4()).upper()
def filtro(tipo, sort=False):
    rows=[{"Bounded":True,"Operator":4,"Property":"Type","Removable":False,
           "Values":{"Enumeration":{"Value":tipo,"WFSerializationType":"WFStringSubstitutableState"}}},
          {"Bounded":True,"Operator":1001,"Property":"Start Date","Removable":False,
           "Values":{"Number":"1","Unit":16}}]
    p={"UUID":U(),"WFContentItemFilter":{"Value":{"WFActionParameterFilterPrefix":1,"WFContentPredicateBoundedDate":False,
        "WFActionParameterFilterTemplates":rows},"WFSerializationType":"WFContentPredicateTableTemplate"}}
    if sort:
        p.update({"WFContentItemSortProperty":"Start Date","WFContentItemSortOrder":"Latest First",
                  "WFContentItemLimitEnabled":True,"WFContentItemLimitNumber":1.0})
    return {"WFWorkflowActionIdentifier":"is.workflow.actions.filter.health.quantity","WFWorkflowActionParameters":p}
def det(src, prop):
    return {"WFWorkflowActionIdentifier":"is.workflow.actions.properties.health.quantity","WFWorkflowActionParameters":{
        "UUID":U(),"WFContentItemPropertyName":prop,
        "WFInput":{"Value":{"OutputName":"Health Samples","OutputUUID":src["WFWorkflowActionParameters"]["UUID"],"Type":"ActionOutput"},
                   "WFSerializationType":"WFTextTokenAttachment"}}}
def tok(a, name):
    return {"Value":{"attachmentsByRange":{"{0, 1}":{"OutputUUID":a["WFWorkflowActionParameters"]["UUID"],"OutputName":name,"Type":"ActionOutput"}},
            "string":"￼"},"WFSerializationType":"WFTextTokenString"}
def txt(s): return {"Value":{"string":s},"WFSerializationType":"WFTextTokenString"}
def item(k,v): return {"WFItemType":0,"WFKey":txt(k),"WFValue":v}
def coment(s): return {"WFWorkflowActionIdentifier":"is.workflow.actions.comment","WFWorkflowActionParameters":{"UUID":U(),"WFCommentActionText":s}}
passos=filtro("Steps"); passosV=det(passos,"Value")
sono=filtro("Sleep"); sonoD=det(sono,"Duration"); sonoT=det(sono,"Value")
fc=filtro("Resting Heart Rate",True); fcV=det(fc,"Value")
en=filtro("Active Calories"); enV=det(en,"Value")
req={"WFWorkflowActionIdentifier":"is.workflow.actions.downloadurl","WFWorkflowActionParameters":{
  "UUID":U(),"WFURL":"https://uafyxzseyyevvdwnctfm.supabase.co/functions/v1/jarvis-saude","WFHTTPMethod":"POST","WFHTTPBodyType":"JSON",
  "WFHTTPHeaders":{"Value":{"WFDictionaryFieldValueItems":[item("x-jarvis-saude",txt("COLE_AQUI_O_TOKEN_DO_JARVIS"))]},"WFSerializationType":"WFDictionaryFieldValue"},
  "WFJSONValues":{"Value":{"WFDictionaryFieldValueItems":[
     item("passos",tok(passosV,"Value")),item("sono",tok(sonoD,"Duration")),item("sono_tipo",tok(sonoT,"Value")),
     item("fc_repouso",tok(fcV,"Value")),item("energia",tok(enV,"Value"))]},"WFSerializationType":"WFDictionaryFieldValue"}}}
acoes=[coment("JARVIS Saude: envia as ultimas 24 h (passos, sono, FC em repouso e energia ativa) para o bom dia. Cole o token do JARVIS no cabecalho x-jarvis-saude da ultima acao."),
       passos,passosV,sono,sonoD,sonoT,fc,fcV,en,enV,req]
w={"WFWorkflowActions":acoes,"WFWorkflowClientVersion":"2700.0.4","WFWorkflowHasOutputFallback":False,
   "WFWorkflowIcon":{"WFWorkflowIconGlyphNumber":59446,"WFWorkflowIconStartColor":4282601983},
   "WFWorkflowImportQuestions":[],"WFWorkflowInputContentItemClasses":[],"WFWorkflowMinimumClientVersion":900,
   "WFWorkflowMinimumClientVersionString":"900","WFWorkflowName":"JARVIS Saúde","WFWorkflowOutputContentItemClasses":[],"WFWorkflowTypes":[]}
plistlib.dump(w,open("JARVIS Saude.plist","wb"),fmt=plistlib.FMT_BINARY)
print("ok")
