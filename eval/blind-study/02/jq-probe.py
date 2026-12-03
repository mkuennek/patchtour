import subprocess,sys,json
mode=sys.argv[1]
values={'letters':['áZ日本a😀@'], 'nul':['A\0z',''], 'types':[None,['A']]}
expr='[(try ascii_downcase catch .), (try ascii_upcase catch .)]'
for value in values[mode]:
 r=subprocess.run(['./jq','-c',expr],input=json.dumps(value),capture_output=True,text=True,check=True)
 print(json.dumps(value,ensure_ascii=False),'->',r.stdout.strip())
