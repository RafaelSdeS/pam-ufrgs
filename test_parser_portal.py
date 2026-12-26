"""python3 test_parser_portal.py — os mesmos casos de app-frontend/src/utils/turmasHtmlParser.test.js."""

import tempfile
import unittest

from parser_portal import (
    PERIODO_LETIVO, SEM_PROFESSOR, identificar_curriculo, ler_arquivo, parse_horarios, parse_html_portal,
    parse_professores, separar_grupos)


def linha(*celulas):
    return '<tr>' + ''.join(f'<td>{c}</td>' for c in celulas) + '</tr>'


PAGINA = (
    '<p>Grupo de Matrícula: <b>ENGENHARIA DA COMPUTAÇÃO</b></p><p>Situação em 10/02/27 - 06:52</p><table class="modelo1">'
    + linha('Atividades de Ensino', 'Créditos', 'Turma', 'Vagas', '', '', '', '', 'Horários', 'Professores')
    + linha('(INF01203) ESTRUTURAS DE DADOS - CIC', '4', 'A', '30', '', '', '', '',
            'Terça 10:30-12:10 2Sala 101 - Campus: Vale Observação: Somente EAD;', 'ANA LIMA - Ministrante')
    + linha('', '', 'B', '-', '', '', '', '', '', '')
    + linha('linha de rodapé') + '</table>')


class ParserPortalTest(unittest.TestCase):
    def test_aulas_coladas_e_creditos_colados_na_sala(self):
        texto = 'Terça 10:30-12:10 2Sala 101 - Campus: ValeQuinta 8:30-10:10 2SALA DE AULA 7 - Campus: Vale'
        self.assertEqual(parse_horarios(texto), [
            {'day_of_week': 'Terça-feira', 'start_time': '10:30:00', 'end_time': '12:10:00', 'room': 'Sala 101 - Campus: Vale'},
            {'day_of_week': 'Quinta-feira', 'start_time': '08:30:00', 'end_time': '10:10:00', 'room': 'SALA DE AULA 7 - Campus: Vale'},
        ])

    def test_separadores_e_dias_sem_acento(self):
        horarios = parse_horarios('Tera 13:30 às 15:10 4; Sbado 8:30-11:50 (Lab 2); Sexta-feira das 18:30 a 20:10')
        self.assertEqual([(h['day_of_week'], h['room']) for h in horarios],
                         [('Terça-feira', ''), ('Sábado', 'Lab 2'), ('Sexta-feira', '')])
        self.assertEqual(parse_horarios(''), [])

    def test_professores(self):
        casos = {
            "ANA D'ÁVILA - Ministrante de 10/08/2026 a 19/12/2026 - Responsável pelo conceitoJOSÉ LIMA - Ministrante":
                (["ANA D'ÁVILA", 'JOSÉ LIMA'], "ANA D'ÁVILA"),
            'MARIA SILVA - Regente': (['MARIA SILVA'], ''),
            'MARIA SILVA - Responsável pelo conceito': (['MARIA SILVA'], 'MARIA SILVA'),
            'MARIA SILVA': (['MARIA SILVA'], 'MARIA SILVA'),
            'PROFESSOR 2 - Ministrante': (['PROFESSOR 2'], 'PROFESSOR 2'),
            '': ([], ''),
            'Professor não definido.': ([], ''),
        }
        for texto, esperado in casos.items():
            self.assertEqual(parse_professores(texto), esperado, texto)

    def test_pagina_do_portal_nas_duas_codificacoes(self):
        for codificacao in ('windows-1252', 'utf-8'):
            with tempfile.NamedTemporaryFile('w', encoding=codificacao, suffix='.html') as f:
                f.write(PAGINA)
                f.flush()
                html = ler_arquivo(f.name)
            self.assertEqual(html, PAGINA)
            turmas, disciplinas, situacao = parse_html_portal(html, '2027/1', 'ecp')
            self.assertEqual(situacao, '10/02/27 - 06:52')
            self.assertEqual(disciplinas, {'INF01203': {'code': 'INF01203', 'name': 'ESTRUTURAS DE DADOS', 'credits': 4}})
            a, b = turmas
            self.assertEqual(a, {
                'course_code': 'INF01203', 'section_code': 'A', 'semester': '2027/1',
                'capacity': 30, 'capacity_by_curriculum': {'ECP': 30}, 'curriculums': ['ECP'],
                'professor_name': 'ANA LIMA', 'ministrantes': ['ANA LIMA'], 'responsavel_conceito': '',
                'observacao': 'Somente EAD',
                'schedules': [{'day_of_week': 'Terça-feira', 'start_time': '10:30:00', 'end_time': '12:10:00', 'room': 'Sala 101 - Campus: Vale'}],
            })
            # A disciplina só aparece na primeira das suas turmas.
            self.assertEqual((b['course_code'], b['section_code'], b['capacity']), ('INF01203', 'B', 10))
            self.assertEqual((b['professor_name'], b['ministrantes'], b['schedules']), (SEM_PROFESSOR, [], []))

    def test_pagina_sem_turmas(self):
        self.assertEqual(parse_html_portal('<p>Faça login</p>', '2027/1', 'cic'), ([], {}, None))

    def test_curso_pelo_nome_exato_do_grupo_ou_pelo_nome_do_arquivo(self):
        for grupo, curso in {
            'CIÊNCIA DA COMPUTAÇÃO': 'cic', 'ENGENHARIA DA COMPUTAÇÃO': 'ecp',
            'ENGENHARIA ELÉTRICA': None, 'CIÊNCIA DE DADOS - SERRA': None, 'ANÁLISES CLÍNICAS - FAR': None,
        }.items():
            self.assertEqual(identificar_curriculo(f'Grupo de Matrícula: <b>{grupo}</b>', 'cic.html'), (curso, grupo))
        self.assertEqual(identificar_curriculo('', 'ecp_27_1.html')[0], 'ecp')
        self.assertIsNone(identificar_curriculo('', 'pagina.html')[0])

    def test_separa_os_grupos_do_coletor_e_le_o_periodo(self):
        secoes = ['<section class="pam-grupo">um</section>\n', '<section class="pam-grupo">dois</section>']
        self.assertEqual(separar_grupos('<meta charset="utf-8">\n' + ''.join(secoes)), secoes)
        self.assertEqual(separar_grupos(PAGINA), [PAGINA])
        opcoes = '<option value="2027012">2027/1</option><option value="2026022" selected="selected">2026/2</option>'
        self.assertEqual(PERIODO_LETIVO.search(opcoes)[1], '2026/2')


if __name__ == '__main__':
    unittest.main()
