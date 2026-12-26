"""
Lê as páginas "Horário das Turmas" salvas do Portal do Aluno da UFRGS.

As mesmas regras existem em JavaScript em app-frontend/src/utils/turmasHtmlParser.js (upload de
turmas pelo usuário): se o formato do portal mudar, os dois mudam juntos.
"""

import json
import os
import re

from bs4 import BeautifulSoup

SEM_PROFESSOR = 'Professor não definido'

# O portal às vezes perde o acento: "Tera", "Sbado".
DIAS = {
    'segunda': 'Segunda-feira',
    'terça': 'Terça-feira', 'terca': 'Terça-feira', 'tera': 'Terça-feira',
    'quarta': 'Quarta-feira',
    'quinta': 'Quinta-feira',
    'sexta': 'Sexta-feira',
    'sábado': 'Sábado', 'sabado': 'Sábado', 'sbado': 'Sábado',
    'domingo': 'Domingo',
}
DIA = f"({'|'.join(DIAS)})[a-z-]*" + r'\s+(?:das\s+)?'
INICIO_DE_AULA = re.compile(rf'(?={DIA}\d{{1,2}}:\d{{2}})', re.IGNORECASE)
AULA = re.compile(rf'{DIA}(\d{{1,2}}:\d{{2}})\s*(?:-|as|às|a)\s*(\d{{1,2}}:\d{{2}})\s*(.*)', re.IGNORECASE | re.DOTALL)

RESPONSAVEL = 'Respons[a-zÀ-ÖØ-öø-ÿ]*'
PROFESSOR = re.compile(
    rf"([A-Za-zÀ-ÖØ-öø-ÿ\s.\-']+?)\s*-\s*(Ministrante|Regente|{RESPONSAVEL})"
    r'(?:\s+de\s+\d{2}/\d{2}/\d{4}\s+a\s+\d{2}/\d{2}/\d{4})?'
    rf'(\s*-\s*{RESPONSAVEL}(?:\s+pelo)?(?:\s+conceito)?)?',
    re.IGNORECASE)
RESTO_DE_PAPEL = re.compile(rf'^(?:-\s*|{RESPONSAVEL}(?:\s+pelo)?(?:\s+conceito)?\s*)+', re.IGNORECASE)
SEPARADOR_DE_PAPEL = re.compile(r'\s+-\s+(?:Ministrante|Regente|Respons)', re.IGNORECASE)

OBSERVACAO = re.compile(r'Observa[çc][ãa]o(?:es)?:\s*(.*)', re.IGNORECASE | re.DOTALL)
SITUACAO = re.compile(
    r'Situa\w*\s+em\s+(\d{1,2}/\d{1,2}/\d{2,4}\s*(?:-\s*|às\s*|as\s*|\s+)\d{1,2}:\d{2})', re.IGNORECASE)
GRUPO_DE_MATRICULA = re.compile(r'Grupo de Matr[íi]cula:\s*(?:<[^>]+>)*\s*([^<&]+)', re.IGNORECASE)
PERIODO_LETIVO = re.compile(r'<option[^>]*\sselected[^>]*>\s*(\d{4}/[12])\s*<', re.IGNORECASE)

# Cursos que o app tem, pelo nome exato do grupo de matrícula. Os outros grupos não são importados:
# "CIÊNCIA DE DADOS - SERRA" não pode cair em CIC.
CURSOS_DO_APP = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'app-frontend/src/data/courses.json')
with open(CURSOS_DO_APP, encoding='utf-8') as f:
    CURSO_POR_GRUPO = {curso['portal_group']: codigo.lower() for codigo, curso in json.load(f).items()}


def ler_arquivo(caminho):
    """O portal serve windows-1252, mas o navegador pode salvar a página em UTF-8."""
    with open(caminho, 'rb') as f:
        conteudo = f.read()
    try:
        texto = conteudo.decode('utf-8')
        if '\ufffd' not in texto:
            return texto
    except UnicodeDecodeError:
        pass
    try:
        return conteudo.decode('windows-1252')
    except UnicodeDecodeError:
        return conteudo.decode('latin1')


def limpar_sala(texto):
    sala = re.sub(r'^\d+(?=[A-Za-zÀ-ÖØ-öø-ÿ])', '', texto)  # número de créditos colado na sala: "2Sala 101"
    sala = re.sub(r'\b\d+(?=(?:SALA|LABORAT[OÓ]RIO|AUDIT[OÓ]RIO|PR[EÉ]DIO)\b)', '', sala, flags=re.IGNORECASE)
    sala = re.sub(r'^[-\s(]+|[)\s]+$', '', sala)
    return '' if sala.isdigit() else sala


def parse_horarios(texto):
    """As aulas costumam vir coladas: 'Terça 10:30-12:10 2Sala 101 - Campus: ValeQuinta 10:30-12:10 ...'."""
    horarios = []
    for bloco in texto.split(';'):
        inicios = [m.start() for m in INICIO_DE_AULA.finditer(bloco)]
        for inicio, fim in zip(inicios, inicios[1:] + [None]):
            aula = AULA.match(bloco[inicio:fim].strip())
            if aula:
                dia, comeca, termina, sala = aula.groups()
                horarios.append({
                    'day_of_week': DIAS[dia.lower()],
                    'start_time': f'{comeca:0>5}:00',
                    'end_time': f'{termina:0>5}:00',
                    'room': limpar_sala(sala),
                })
    return horarios


def parse_professores(texto):
    """'FULANO - Ministrante de 10/08/2026 a 19/12/2026 - Responsável pelo conceito...' -> (['FULANO', ...], 'FULANO')"""
    if texto.strip(' .').lower() == SEM_PROFESSOR.lower():  # o portal escreve com ponto final
        return [], ''
    por_papel = {'ministrante': [], 'regente': [], 'responsavel': []}
    for nome, papel, tambem_responsavel in PROFESSOR.findall(texto):
        nome = re.sub(r'^[-\s]+|[-\s]+$', '', RESTO_DE_PAPEL.sub('', nome.strip()))
        papel = papel.lower()
        papeis = [papel if papel in por_papel else 'responsavel']
        if tambem_responsavel:
            papeis.append('responsavel')
        for p in papeis:
            if nome and nome not in por_papel[p]:
                por_papel[p].append(nome)

    responsavel = ''.join(por_papel['responsavel'][:1])
    ministrantes = por_papel['ministrante'] or por_papel['regente'] or [responsavel]
    if not any(ministrantes):
        # Fora do formato esperado: fica o que vier antes do papel.
        responsavel = SEPARADOR_DE_PAPEL.split(texto)[0].strip()
        ministrantes = [responsavel]
    return [nome for nome in ministrantes if nome], responsavel


def separar_grupos(html):
    """O arquivo de coletar_turmas.js traz vários grupos; a página salva à mão, um só."""
    return re.split(r'(?=<section class="pam-grupo">)', html)[1:] or [html]


def identificar_curriculo(html, nome_do_arquivo):
    """
    Devolve (curso, grupo): o curso sai do grupo de matrícula escrito na página ou, na falta dele, do
    nome do arquivo (cic*.html, ecp*.html). É None quando o app não tem o curso.
    """
    grupo = GRUPO_DE_MATRICULA.search(html)
    if grupo:
        nome = grupo[1].strip()
        return CURSO_POR_GRUPO.get(nome.upper()), nome
    return next((curso for curso in CURSO_POR_GRUPO.values() if curso in nome_do_arquivo.lower()), None), nome_do_arquivo


def parse_html_portal(html, semestre, curriculo):
    """
    Devolve (turmas, disciplinas, situacao) de um grupo de matrícula: turmas no formato de
    academic_data.json, disciplinas {codigo: {code, name, credits}} e situacao a data em que o portal
    gerou a página.
    """
    situacao = SITUACAO.search(html)
    turmas = []
    disciplinas = {}

    tabela = BeautifulSoup(html, 'html.parser').find('table', class_='modelo1')
    codigo = None
    for linha in tabela.find_all('tr') if tabela else []:
        colunas = [celula.get_text(strip=True) for celula in linha.find_all(['td', 'th'])]
        if len(colunas) < 10 or 'Atividades de Ensino' in colunas[0] or 'Créditos' in colunas[1]:
            continue

        # A disciplina só aparece na primeira das suas turmas.
        disciplina = re.search(r'\(([A-Z0-9]+)\)\s*(.*)', colunas[0])
        if disciplina:
            codigo, nome = disciplina[1], disciplina[2].strip()
            disciplinas.setdefault(codigo, {
                'code': codigo,
                'name': re.sub(r'\s+-\s+[A-Z0-9/]+$', '', nome),
                'credits': int(colunas[1]) if colunas[1].isdigit() else 4,
            })
        if not codigo or not colunas[2]:
            continue

        vagas = int(colunas[3]) if colunas[3].isdigit() else 10
        observacao = OBSERVACAO.search(colunas[8])
        ministrantes, responsavel = parse_professores(colunas[9])
        turmas.append({
            'course_code': codigo,
            'section_code': colunas[2],
            'semester': semestre,
            'capacity': vagas,
            'capacity_by_curriculum': {curriculo.upper(): vagas},
            'professor_name': ' e '.join(ministrantes) or SEM_PROFESSOR,
            'ministrantes': ministrantes,
            'responsavel_conceito': responsavel,
            'observacao': re.sub(r';$', '', observacao[1].strip()).strip() if observacao else '',
            'schedules': parse_horarios(colunas[8][:observacao.start()] if observacao else colunas[8]),
            'curriculums': [curriculo.upper()],
        })

    return turmas, disciplinas, situacao[1].strip() if situacao else None
