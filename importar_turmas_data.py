#!/usr/bin/env python3
"""
Atualiza app-frontend/src/data/academic_data.json com os HTMLs do Portal do Aluno.

Para cada pasta turmas_data/<semestre>/ (ex.: 26_2):
1. Lê os .html novos da pasta (ou os de imported/, com --reimport_from_imported): o arquivo baixado
   por coletar_turmas.js, com um ou mais grupos de matrícula, ou páginas salvas à mão.
2. Compara com o que já está no JSON e mostra o que mudou, separado por curso (CIC e ECP).
3. Grava as turmas do semestre no JSON e move os HTMLs lidos para imported/.
"""

import argparse
import json
import os
import re
import shutil
import sys
from datetime import datetime

from parser_portal import (
    PERIODO_LETIVO, SEM_PROFESSOR, identificar_curriculo, ler_arquivo, parse_html_portal, separar_grupos)


def nome_do_semestre(pasta):
    """'26_2' ou '2026_2' -> '2026/2'"""
    m = re.fullmatch(r'(?:20)?(\d{2})[_-]([12])', pasta)
    return f'20{m[1]}/{m[2]}' if m else pasta


def listar_htmls(pasta):
    if not os.path.isdir(pasta):
        return []
    caminhos = [os.path.join(pasta, nome) for nome in sorted(os.listdir(pasta)) if nome.lower().endswith('.html')]
    return [c for c in caminhos if os.path.isfile(c)]


def descrever_horarios(horarios):
    return '; '.join(
        f"{h['day_of_week']} {h['start_time'][:5]}-{h['end_time'][:5]}" + (f" ({h['room']})" if h['room'] else '')
        for h in horarios) or 'Sem horários definidos'


# ---------- leitura

def juntar_turma(turma, repetida):
    """A mesma turma pode aparecer em mais de uma linha ou arquivo: fica a versão mais completa."""
    if repetida['capacity'] > turma['capacity']:
        turma['capacity'] = repetida['capacity']
        turma['capacity_by_curriculum'] = repetida['capacity_by_curriculum']

    # Mais aulas ou, com o mesmo número delas, mais detalhes (a sala).
    completude = lambda horarios: (len(horarios), len(descrever_horarios(horarios)))
    mais_horarios = completude(repetida['schedules']) > completude(turma['schedules'])
    ganhou_professor = turma['professor_name'] == SEM_PROFESSOR != repetida['professor_name']
    if mais_horarios or ganhou_professor:
        for campo in ('schedules', 'professor_name', 'ministrantes', 'responsavel_conceito'):
            turma[campo] = repetida[campo]
        turma['observacao'] = repetida['observacao'] or turma['observacao']
    elif repetida['ministrantes']:
        turma['ministrantes'] = list(dict.fromkeys(turma['ministrantes'] + repetida['ministrantes']))
        turma['professor_name'] = ' e '.join(turma['ministrantes'])

    turma['responsavel_conceito'] = turma['responsavel_conceito'] or repetida['responsavel_conceito']
    turma['observacao'] = turma['observacao'] or repetida['observacao']


def paginas_do_app(arquivo, semestre):
    """Gera (curriculo, grupo, html) das páginas do semestre cujo curso o app tem, e avisa das outras."""
    fora_do_app = []
    for html in separar_grupos(ler_arquivo(arquivo)):
        curriculo, grupo = identificar_curriculo(html, os.path.basename(arquivo))
        periodo = PERIODO_LETIVO.search(html)
        if periodo and periodo[1] != semestre:
            # O portal abre no semestre atual: é fácil esquecer de trocar antes de salvar.
            print(f'     [AVISO] {grupo}: a página é de {periodo[1]}, não de {semestre}; ignorada.')
        elif curriculo:
            yield curriculo, grupo, html
        else:
            fora_do_app.append(grupo)
    if fora_do_app:
        print(f"     [INFO] {len(fora_do_app)} grupo(s) sem curso no app, ignorado(s): {'; '.join(fora_do_app)}")


def ler_htmls(arquivos, semestre):
    """Devolve ({curriculo: {turmas, disciplinas, situacao}}, arquivos lidos)."""
    cursos = {}
    lidos = []
    for arquivo in arquivos:
        print(f'  -> Extraindo dados de: {arquivo} ...')
        for curriculo, grupo, html in paginas_do_app(arquivo, semestre):
            turmas, disciplinas, situacao = parse_html_portal(html, semestre, curriculo)
            if not turmas:
                # Página de erro ou de login salva por engano: seguir apagaria as turmas do semestre.
                print(f'     [AVISO] {grupo}: nenhuma turma encontrada; página ignorada.')
                continue
            if arquivo not in lidos:
                lidos.append(arquivo)
            juntar_pagina(cursos, curriculo, turmas, disciplinas, situacao)

    for curso in cursos.values():
        for turma in curso['turmas'].values():
            turma['course_name'] = curso['disciplinas'][turma['course_code']]['name']
    return cursos, lidos


def juntar_pagina(cursos, curriculo, turmas, disciplinas, situacao):
    curso = cursos.setdefault(curriculo, {'turmas': {}, 'disciplinas': {}, 'situacao': None})
    if situacao:
        print(f'     [TIMESTAMP] {curriculo.upper()}: situação em {situacao}')
        curso['situacao'] = situacao
    curso['disciplinas'].update(disciplinas)
    for turma in turmas:
        chave = (turma['course_code'], turma['section_code'])
        if chave in curso['turmas']:
            juntar_turma(curso['turmas'][chave], turma)
        else:
            curso['turmas'][chave] = turma


# ---------- relatório

def diferencas(antes, depois):
    msgs = []
    if antes['capacity'] != depois['capacity']:
        msgs.append(f"Vagas: {antes['capacity']} -> {depois['capacity']}")
    if antes['professor_name'] != depois['professor_name']:
        msgs.append(f"Professor: '{antes['professor_name']}' -> '{depois['professor_name']}'")
    horarios_antes, horarios_depois = descrever_horarios(antes['schedules']), descrever_horarios(depois['schedules'])
    if horarios_antes != horarios_depois:
        msgs.append(f'Horários/Salas:\n      Anterior: {horarios_antes}\n      Novo:     {horarios_depois}')
    if antes['observacao'] != depois['observacao']:
        msgs.append(f"Observação: '{antes['observacao']}' -> '{depois['observacao']}'")
    return msgs


def imprimir_relatorio(titulo, antes, depois):
    """Compara {(disciplina, turma): dados} e devolve se algo mudou."""
    adicionadas = [t for chave, t in sorted(depois.items()) if chave not in antes]
    removidas = [t for chave, t in sorted(antes.items()) if chave not in depois]
    alteradas = [(t, msgs) for chave, t in sorted(depois.items()) if chave in antes and (msgs := diferencas(antes[chave], t))]

    print(f'\n--- RELATÓRIO DE DIFERENÇAS ({titulo}) ---')
    mudou = bool(adicionadas or removidas or alteradas)
    if not mudou:
        print('  [✓] Nenhuma diferença encontrada em relação à importação anterior.')
    if adicionadas:
        print(f'\n[+] TURMAS ADICIONADAS ({len(adicionadas)}):')
        for t in adicionadas:
            print(f"  + {t['course_code']} Turma {t['section_code']} (Vagas: {t['capacity']}, Prof: {t['professor_name']})")
            print(f"    Horários: {descrever_horarios(t['schedules'])}")
    if alteradas:
        print(f'\n[*] TURMAS ALTERADAS ({len(alteradas)}):')
        for t, msgs in alteradas:
            print(f"  * {t['course_code']} ({t['course_name']}) - Turma {t['section_code']}:")
            for msg in msgs:
                print(f'    - {msg}')
    if removidas:
        print(f'\n[-] TURMAS REMOVIDAS ({len(removidas)}):')
        for t in removidas:
            print(f"  - {t['course_code']} ({t['course_name']}) - Turma {t['section_code']}")

    inalteradas = len(depois) - len(adicionadas) - len(alteradas)
    print(f'\nResumo {titulo}: {len(adicionadas)} adicionadas | {len(alteradas)} alteradas | '
          f'{len(removidas)} removidas | {inalteradas} sem mudanças')
    return mudou


# ---------- gravação

def atualizar_curso(base, curriculo, semestre, curso):
    """Troca as turmas do semestre e acrescenta disciplinas, preservando os pré-requisitos já cadastrados."""
    disciplinas = base['courses'].setdefault(curriculo, {})
    for codigo, nova in curso['disciplinas'].items():
        if codigo not in disciplinas:
            print(f"[AVISO] {codigo} ({nova['name']}) não está na matriz de {curriculo.upper()} do app e não conta como eletiva. "
                  'Se a matriz oficial mudou, tire o counts_as_elective e preencha os pré-requisitos no JSON.')
        disciplinas.setdefault(codigo, {
            **nova, 'min_credits_required': 0, 'prerequisites': [], 'counts_as_elective': False}).update(nova)

    outros_semestres = [t for t in base['turmas'].get(curriculo, []) if t['semester'] != semestre]
    base['turmas'][curriculo] = sorted(
        outros_semestres + list(curso['turmas'].values()), key=lambda t: (t['course_code'], t['section_code']))

    if curso['situacao']:
        base['last_updated_by_curriculum'][curriculo.upper()] = curso['situacao']


def mover_para_imported(arquivos):
    print('\nMovendo arquivos HTML para a pasta imported/...')
    horario = datetime.now().strftime('%Y%m%d_%H%M%S')
    for arquivo in arquivos:
        pasta, nome = os.path.split(arquivo)
        base, ext = os.path.splitext(nome)
        destino = os.path.join(pasta, 'imported', f'{base}_{horario}{ext}')
        os.makedirs(os.path.dirname(destino), exist_ok=True)
        shutil.move(arquivo, destino)
        print(f'  [MOVIDO] {nome} -> {destino}')


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('--turmas_data_dir', default='turmas_data', help='pasta com uma subpasta por semestre')
    parser.add_argument('--json_path', default='app-frontend/src/data/academic_data.json', help='caminho do academic_data.json')
    parser.add_argument('--reimport_from_imported', action='store_true', help='sem HTMLs novos no semestre, relê os de imported/')
    args = parser.parse_args()

    if not os.path.isdir(args.turmas_data_dir):
        sys.exit(f'[ERRO] Diretório {args.turmas_data_dir} não encontrado.')
    if not os.path.isfile(args.json_path):
        sys.exit(f'[ERRO] Arquivo JSON {args.json_path} não encontrado.')
    with open(args.json_path, encoding='utf-8') as f:
        base = json.load(f)

    mudou = False
    for pasta in sorted(os.listdir(args.turmas_data_dir)):
        caminho = os.path.join(args.turmas_data_dir, pasta)
        if not os.path.isdir(caminho):
            continue
        semestre = nome_do_semestre(pasta)
        novos = listar_htmls(caminho)
        arquivos = novos
        if not novos and args.reimport_from_imported:
            arquivos = listar_htmls(os.path.join(caminho, 'imported'))
        if not arquivos:
            print(f'[INFO] Semestre {semestre} ({pasta}): nenhum arquivo HTML novo para importar.')
            continue

        print(f'\n=== IMPORTANDO SEMESTRE {semestre} ({pasta}) ===')
        cursos, lidos = ler_htmls(arquivos, semestre)
        if not cursos:
            continue
        for curriculo, curso in sorted(cursos.items()):
            antes = {(t['course_code'], t['section_code']): t
                     for t in base['turmas'].get(curriculo, []) if t['semester'] == semestre}
            mudou |= imprimir_relatorio(f'{curriculo.upper()} - {semestre}', antes, curso['turmas'])
            atualizar_curso(base, curriculo, semestre, curso)

        situacoes = base['last_updated_by_curriculum']
        base['last_updated'] = situacoes.get('CIC') or situacoes.get('ECP') or datetime.now().strftime('%d/%m/%y - %H:%M')
        with open(args.json_path, 'w', encoding='utf-8') as f:
            json.dump(base, f, ensure_ascii=False, indent=2)
        print(f'\n[OK] Arquivo atualizado: {args.json_path}')
        if novos:
            mover_para_imported(lidos)

    print('\nConcluído. ' + ('Confira o relatório acima antes de commitar.' if mudou else 'Nenhuma turma mudou.'))


if __name__ == '__main__':
    main()
