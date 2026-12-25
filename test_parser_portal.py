"""python3 test_parser_portal.py — os mesmos casos de app-frontend/src/utils/turmasHtmlParser.test.js."""

import os
import tempfile
import unittest

from parser_portal import SEM_PROFESSOR, parse_horarios, parse_html_portal, parse_professores


def linha(*celulas):
    return '<tr>' + ''.join(f'<td>{c}</td>' for c in celulas) + '</tr>'


PAGINA = (
    '<p>Grupo de Matrícula: <b>ENGENHARIA DE COMPUTAÇÃO</b></p><p>Situação em 10/02/27 - 06:52</p><table class="modelo1">'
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
        }
        for texto, esperado in casos.items():
            self.assertEqual(parse_professores(texto), esperado, texto)

    def ler(self, html, nome='pagina.html', codificacao='windows-1252'):
        with tempfile.TemporaryDirectory() as pasta:
            caminho = os.path.join(pasta, nome)
            with open(caminho, 'w', encoding=codificacao) as f:
                f.write(html)
            return parse_html_portal(caminho, '2027/1')

    def test_pagina_do_portal_nas_duas_codificacoes(self):
        for codificacao in ('windows-1252', 'utf-8'):
            turmas, disciplinas, curriculo, situacao = self.ler(PAGINA, codificacao=codificacao)
            self.assertEqual((curriculo, situacao), ('ecp', '10/02/27 - 06:52'))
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

    def test_curso_pelo_nome_do_arquivo_e_pagina_sem_turmas(self):
        self.assertEqual(self.ler('<p>Faça login</p>', nome='cic_27_1.html'), ([], {}, 'cic', None))


if __name__ == '__main__':
    unittest.main()
