"""python3 test_parser_portal.py — os mesmos casos de app-frontend/src/utils/turmasHtmlParser.test.js."""

import unittest

from parser_portal import parse_horarios, parse_professores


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


if __name__ == '__main__':
    unittest.main()
