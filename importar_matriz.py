#!/usr/bin/env python3
"""
Atualiza a matriz de um curso do app com o relatório oficial da UFRGS.

    python3 importar_matriz.py ECP ~/Downloads/relatorio.html

O curso precisa estar em app-frontend/src/data/courses.json. O relatório é a página do endereço
`report` dele, salva pelo navegador; com "&periodo=2027012" no fim, é a matriz de 2027/1. O script:
1. Grava as obrigatórias, os créditos exigidos e as dispensas por semestre de ingresso em
   app-frontend/src/data/curriculums/<curso>.json.
2. Atualiza as disciplinas do curso em academic_data.json: créditos, pré-requisitos, quais contam
   como eletiva e os códigos antigos (synonyms) que o histórico ainda traz.
3. Mostra o que mudou e o que precisa de uma decisão sua.
"""

import argparse
import json
import os
import re

from bs4 import BeautifulSoup

from parser_portal import CURSOS_DO_APP, ler_arquivo

DADOS = os.path.dirname(CURSOS_DO_APP)
CODIGO = re.compile(r'[A-Z]{3}\d{5}')
LIMIARES = {'Obrigatórios': 'min_credits_required', 'Eletivos': 'min_elective_credits_required'}
# Ninguém que entrou antes disso ainda está no curso.
PRIMEIRO_INGRESSO = '2010/1'


# ---------- leitura

def opcoes(celula):
    """'A e B ou C' -> [['A', 'B'], ['C']]: cada linha da célula começa com "e" ou "ou"."""
    saida = [[]]
    for linha in celula.find_all('span'):
        conectivo, texto = re.match(r'[\s-]*(ou\s|e\s)?\s*(.*)', re.sub(r'\s+', ' ', linha.get_text()).strip()).groups()
        if conectivo and conectivo.strip() == 'ou':
            saida.append([])
        saida[-1].append(texto)
    return saida


def ler_relatorio(html):
    """Devolve {creditos, disciplinas, liberacoes}, com os textos como estão na página."""
    pagina = BeautifulSoup(html, 'html.parser')
    texto = pagina.get_text(' ')
    creditos = {chave: int(re.search(rf'Créditos {nome}:\s*(\d+)', texto)[1]) for chave, nome in
                (('mandatory', 'Obrigatórios'), ('elective', 'Eletivos'), ('complementary', 'Complementares'))}

    disciplinas, liberacoes = [], []
    for titulo in pagina.find_all('legend'):
        secao = titulo.get_text(strip=True)
        for linha in titulo.parent.find_all('tr', class_=['modelo1odd', 'modelo1even']):
            celulas = linha.find_all('td')
            if secao == 'Liberações':
                liberacoes.append((celulas[0].get_text(strip=True), opcoes(celulas[2])))
            elif 'Etapa' in secao:
                disciplinas.append({
                    'codigo': celulas[0].get_text(strip=True),
                    'nome': re.sub(r'\s+', ' ', next(celulas[1].stripped_strings)),
                    'etapa': int(re.sub(r'\D', '', secao) or 0),
                    'carater': celulas[2].get_text(strip=True),
                    'creditos': int(celulas[3].get_text(strip=True) or 0),
                    'horas': int(celulas[4].get_text(strip=True) or 0),
                    'requisitos': opcoes(celulas[1]),
                })
    return {'creditos': creditos, 'disciplinas': disciplinas, 'liberacoes': liberacoes}


# ---------- conversão

def interpretar(opcao, curso):
    """['FIS01080 - FÍSICA I - E', 'Créditos Obrigatórios - 40'] -> ({'FIS01181'}, {'min_credits_required': 40})"""
    codigos, limiares = [], {}
    for texto in opcao:
        credito = re.match(r'Créditos (\w+) - (\d+)', texto)
        if credito:
            limiares[LIMIARES[credito[1]]] = int(credito[2])
            continue
        prefixo, _, nome = texto.partition(' - ')
        # Trabalho e estágio não têm código: "TRABALHO - TRABALHO DE GRADUAÇÃO I - ECP".
        codigo = prefixo if CODIGO.fullmatch(prefixo) else curso['own_codes'][nome]
        # O app só conhece a primeira de cada grupo de equivalentes; as outras valem por ela.
        codigo = next((grupo[0] for grupo in curso['equivalents'] if codigo in grupo), codigo)
        if codigo not in codigos:
            codigos.append(codigo)
    return codigos, limiares


def escolher_requisitos(disciplinas, curso, avisos):
    """
    Devolve {codigo: (pré-requisitos, limiares)}. O app não tem "ou": fica a opção que as outras já
    cumprem (exigir INF01185 basta se a alternativa é ENG04055, que exige INF01185).
    """
    interpretadas = {d['codigo']: [interpretar(o, curso) for o in d['requisitos']] for d in disciplinas}

    garantidas = {}

    def cursou(codigos):
        """Tudo o que certamente já fez quem fez estas: elas e o que há em comum nas opções de cada uma."""
        for codigo in codigos:
            if codigo not in garantidas:
                garantidas[codigo] = {codigo}  # antes da recursão, para um ciclo não prendê-la
                possiveis = interpretadas.get(codigo, [([], {})])
                garantidas[codigo] = {codigo}.union(set.intersection(*(cursou(pre) for pre, _ in possiveis)))
        return set().union(*(garantidas[codigo] for codigo in codigos))

    escolhidas = {}
    for codigo, possiveis in interpretadas.items():
        escolhidas[codigo] = next((p for p in possiveis if all(cursou(outra).issuperset(p[0]) for outra, _ in possiveis)), None)
        if not escolhidas[codigo]:
            escolhidas[codigo] = possiveis[0]
            avisos.append(f'{codigo} aceita {" ou ".join("+".join(c) for c, _ in possiveis)}; '
                          f'o app vai exigir {"+".join(possiveis[0][0])}.')
    return escolhidas


def converter(relatorio, curso):
    """Devolve (matriz, disciplinas com código, dispensas, códigos antigos, avisos)."""
    avisos = []
    disciplinas = []
    principais = {grupo[0] for grupo in curso['equivalents']}
    outras = {codigo for grupo in curso['equivalents'] for codigo in grupo[1:]}
    for d in relatorio['disciplinas']:
        if not d['codigo'] and d['nome'] not in curso['own_codes']:
            raise SystemExit(f'[ERRO] "{d["nome"]}" não tem código no relatório: dê um a ela em own_codes, no courses.json.')
        d = {**d, 'codigo': d['codigo'] or curso['own_codes'][d['nome']]}
        if d['carater'] == 'Alternativa' and d['codigo'] not in principais | outras:
            raise SystemExit(f'[ERRO] {d["codigo"]} ({d["nome"]}, etapa {d["etapa"]}) é uma entre várias: ponha o grupo em '
                             'equivalents, no courses.json, começando pela que o app deve sugerir.')
        d['obrigatoria'] = d['carater'] == 'Obrigatória' or (d['carater'] == 'Alternativa' and d['codigo'] in principais)
        # Eletiva sem crédito é validação de matrícula (VAERE).
        if d['obrigatoria'] or d['creditos']:
            disciplinas.append(d)

    requisitos = escolher_requisitos(disciplinas, curso, avisos)
    conhecidas = {d['codigo'] for d in disciplinas}
    for codigo, (pre, _) in requisitos.items():
        for fora in set(pre) - conhecidas:
            avisos.append(f'{codigo} exige {fora}, que não está na matriz; o app vai ignorar essa exigência.')

    dispensas, antigos = {}, {}
    for codigo, possiveis in relatorio['liberacoes']:
        for opcao in possiveis:
            ingresso = re.match(r'Ingresso até (\d{4}/[12])', opcao[0])
            antigo = CODIGO.match(opcao[0])
            if ingresso and ingresso[1] >= PRIMEIRO_INGRESSO:
                dispensas[codigo] = ingresso[1]
            # Só a troca de uma por uma e sem prazo: duas disciplinas antigas por uma o app não sabe conferir.
            elif antigo and len(opcao) == 1 and '(' not in opcao[0] and antigo[0] not in conhecidas:
                antigos.setdefault(codigo, []).append(antigo[0])

    obrigatorias = [d for d in disciplinas if d['obrigatoria']]
    soma = sum(d['creditos'] for d in obrigatorias)
    if soma != relatorio['creditos']['mandatory']:
        avisos.append(f"As obrigatórias somam {soma} créditos, e o curso exige {relatorio['creditos']['mandatory']}.")
    matriz = {
        'requirements': relatorio['creditos'],
        'entry_waivers': {d['codigo']: dispensas[d['codigo']] for d in obrigatorias if d['codigo'] in dispensas},
        'subjects': [{
            'code': d['codigo'], 'name': d['nome'], 'semester': d['etapa'], 'credits': d['creditos'],
            'carga_horaria': d['horas'], 'prerequisites': requisitos[d['codigo']][0], **requisitos[d['codigo']][1],
        } for d in obrigatorias],
    }
    com_codigo = {d['codigo']: {
        'code': d['codigo'],
        'name': re.sub(r'\s+-\s+[A-Z0-9/]+$', '', d['nome']),  # como parser_portal.py
        'credits': d['creditos'],
        'min_credits_required': 0, **requisitos[d['codigo']][1],
        'prerequisites': requisitos[d['codigo']][0],
        **({'counts_as_elective': False} if d['carater'] == 'Adicional' else {}),
        **({'synonyms': antigos[d['codigo']]} if d['codigo'] in antigos else {}),
    } for d in disciplinas if CODIGO.fullmatch(d['codigo'])}
    return matriz, com_codigo, avisos


def juntar_disciplinas(atuais, oficiais, equivalentes):
    """O nome fica como o Portal escreve, e os códigos antigos postos à mão não se perdem."""
    # As que saíram da matriz ficam, sem contar como eletiva: podem ter turma ou estar no histórico.
    juntas = {codigo: {**d, 'counts_as_elective': False} if CODIGO.fullmatch(codigo) and codigo not in equivalentes else d
              for codigo, d in atuais.items() if codigo not in oficiais}
    for codigo, nova in oficiais.items():
        atual = atuais.get(codigo, {})
        junta = {**nova, 'name': atual.get('name', nova['name'])}
        if set(atual.get('prerequisites', [])) == set(nova['prerequisites']):
            junta['prerequisites'] = atual.get('prerequisites', nova['prerequisites'])
        antigos = list(dict.fromkeys(atual.get('synonyms', []) + nova.get('synonyms', [])))
        if antigos:
            junta['synonyms'] = antigos
        juntas[codigo] = junta
    # Na ordem em que já estavam, para o diff do git mostrar só o que mudou.
    ordem = {codigo: i for i, codigo in enumerate(atuais)}
    return dict(sorted(juntas.items(), key=lambda item: ordem.get(item[0], len(ordem))))


# ---------- relatório e gravação

def imprimir_mudancas(titulo, antes, depois):
    print(f'\n--- {titulo} ---')
    for codigo, d in depois.items():
        if codigo not in antes:
            print(f"  + {codigo} {d['name']} ({d['credits']} créditos)")
        for campo in sorted(set(d) | set(antes.get(codigo, {}))) if codigo in antes else []:
            velho, novo = antes[codigo].get(campo), d.get(campo)
            if velho != novo:
                print(f"  * {codigo} {d['name']}: {campo} {velho} -> {novo}")
    for codigo in antes:
        if codigo not in depois:
            print(f"  - {codigo} {antes[codigo]['name']}")
    print(f'  {len(depois)} disciplinas (eram {len(antes)}).')


def formatar_matriz(matriz):
    """Uma disciplina por linha, para o git mostrar qual delas mudou."""
    linha = lambda valor: json.dumps(valor, ensure_ascii=False)
    disciplinas = ',\n'.join(f'    {linha(d)}' for d in matriz['subjects'])
    return (f'{{\n  "requirements": {linha(matriz["requirements"])},\n'
            f'  "entry_waivers": {linha(matriz["entry_waivers"])},\n  "subjects": [\n{disciplinas}\n  ]\n}}\n')


def ler_json(caminho):
    with open(caminho, encoding='utf-8') as f:
        return json.load(f)


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('curso', help='sigla do curso em courses.json')
    parser.add_argument('relatorio', help='página do relatório, salva pelo navegador')
    parser.add_argument('--dados', default=DADOS, help='pasta de courses.json, academic_data.json e curriculums/')
    args = parser.parse_args()

    curso = ler_json(os.path.join(args.dados, 'courses.json')).get(args.curso)
    if not curso:
        raise SystemExit(f'[ERRO] {args.curso} não está em courses.json.')
    matriz, oficiais, avisos = converter(ler_relatorio(ler_arquivo(args.relatorio)), curso)

    chave = args.curso.lower()
    caminho_matriz = os.path.join(args.dados, 'curriculums', f'{chave}.json')
    antiga = ler_json(caminho_matriz) if os.path.isfile(caminho_matriz) else {'subjects': []}
    imprimir_mudancas('MATRIZ', *({d['code']: d for d in m['subjects']} for m in (antiga, matriz)))
    for campo in ('requirements', 'entry_waivers'):
        if antiga.get(campo) != matriz[campo]:
            print(f'  * {campo}: {antiga.get(campo)} -> {matriz[campo]}')

    caminho_base = os.path.join(args.dados, 'academic_data.json')
    base = ler_json(caminho_base)
    atuais = base['courses'].get(chave, {})
    base['courses'][chave] = juntar_disciplinas(atuais, oficiais, sum(curso['equivalents'], []))
    base['turmas'].setdefault(chave, [])
    imprimir_mudancas('DISCIPLINAS', atuais, base['courses'][chave])

    for aviso in avisos:
        print(f'[AVISO] {aviso}')
    with open(caminho_matriz, 'w', encoding='utf-8') as f:
        f.write(formatar_matriz(matriz))
    with open(caminho_base, 'w', encoding='utf-8') as f:
        json.dump(base, f, ensure_ascii=False, indent=2)
        f.write('\n')
    print('\nConcluído. Confira as mudanças acima antes de commitar.')


if __name__ == '__main__':
    main()
