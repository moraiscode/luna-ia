import re, json, os, datetime

servicos_js = r'C:\Users\ASUS\Documents\MEGA\intranet\web\public\servicos.js'
out_dir = r'C:\Users\ASUS\Documents\MEGA\intranet\luna\api'

with open(servicos_js, 'r', encoding='utf-8') as f:
    src = f.read()

lines = src.split('\n')
clean_lines = []
for line in lines:
    stripped = line.lstrip()
    if stripped.startswith('//'):
        continue
    clean_lines.append(line)
src = '\n'.join(clean_lines)

m = re.search(r'var\s+SERVICOS\s*=\s*(\[[\s\S]*?\]);', src)
if not m:
    print('SERVICOS not found')
    exit(1)

arr_str = m.group(1)
arr_str = re.sub(r'\n\s*', ' ', arr_str)
arr_str = re.sub(r'\b(n|u|e|d|t):', r'"\1":', arr_str)
arr_str = arr_str.replace("'", '"')

servicos = json.loads(arr_str)
print(f'Parsed {len(servicos)} servicos')

info_eixo = {
    'Registro e Profissão': 'Sistemas de registro profissional, inscrição no CRN, emissão de carteiras (ProID), certidões e consulta pública de nutricionistas.',
    'Fiscalização e Normas': 'Sistemas de fiscalização, SisNormas (catálogo de resoluções/portarias), SisNutri (relatórios de fiscalização) e normas do exercício profissional.',
    'Governança e Educação': 'Sistemas de governança: calendário, eleições, consulta pública, EAD (Moodle), vivências em nutrição, pesquisa de inserção e wiki pública.',
    'Gestão Interna': 'Sistemas administrativos internos: SEI (processos eletrônicos), Implanta, SISGP/PGD (teletrabalho), SDPAC (diárias), wiki interna, SisRH, Nuvem (ownCloud), Restrito e DataValid.',
    'Transparência e Ouvidoria': 'Portal da Transparência, site público do CFN, Fala.BR (ouvidoria/LAI), Portal LGPD.',
    'Integrações e BI': 'APIs, gateway de microsserviços, painéis de BI (SEI, relatório de gestão TCU).',
    'Suporte e Segurança': 'Central de Serviços (GLPI), cofre de senhas (SysPass), Portal VPN, formulário CCI, canal de denúncias anônimas.'
}

eixos = {}
for s in servicos:
    e = s['e']
    if e not in eixos:
        eixos[e] = {'nome': e, 'descricao': info_eixo.get(e, ''), 'servicos': []}
    eixos[e]['servicos'].append({
        'nome': s['n'], 'url': s['u'],
        'descricao': s['d'],
        'tags': s.get('t', '').split()
    })

indice = {
    'sistema': 'Intranet do CFN',
    'versao': '2.1.3',
    'descricao': 'Portal interno do Conselho Federal de Nutricao - acesso a sistemas, recursos e informacoes operacionais.',
    'servicos': [{'nome': s['n'], 'url': s['u'], 'eixo': s['e'],
                  'descricao': s['d'],
                  'tags': s.get('t', '').split()} for s in servicos],
    'eixos': list(eixos.values()),
    'estatisticas': {
        'total_servicos': len(servicos),
        'total_eixos': len(eixos)
    }
}

json_path = os.path.join(out_dir, 'indice-ia.json')
with open(json_path, 'w', encoding='utf-8') as f:
    json.dump(indice, f, ensure_ascii=False, indent=2)
jb = json.dumps(indice, ensure_ascii=False)
print(f'[OK] JSON: {json_path} ({len(jb)/1024:.1f} kB)')

today = datetime.date.today()
md = '# Intranet do CFN - Indice de Servicos\n\n'
md += f'> *Ultima atualizacao: {today}*\n\n'
md += f'**Total de servicos:** {len(servicos)}\n'
md += f'**Total de eixos:** {len(eixos)}\n\n'
md += '---\n\n'

for k in sorted(eixos.keys()):
    e = eixos[k]
    md += f'## {e["nome"]}\n'
    md += f'> {e["descricao"]}\n\n'
    for s in e['servicos']:
        md += f'- **{s["nome"]}** - {s["descricao"]}\n'
        md += f'  `tags: {" ".join(s["tags"])}` URL: {s["url"]}\n'
    md += '\n'

md += '---\n'
md += '## Estatisticas\n\n'
md += f'- Total de servicos: {len(servicos)}\n'
md += f'- Total de eixos: {len(eixos)}\n'
md += f'- Ultima atualizacao: {today}\n'

md_path = os.path.join(out_dir, 'indice-ia.md')
with open(md_path, 'w', encoding='utf-8') as f:
    f.write(md)
print(f'[OK] MD: {md_path} ({len(md)/1024:.1f} kB)')

print(f'\n[pronto] Indice gerado com {len(servicos)} servicos.')