"""python3 test_importar_matriz.py — um relatório pequeno, com os casos que o oficial tem."""

import unittest

from importar_matriz import converter, formatar_matriz, juntar_disciplinas, ler_relatorio

CURSO = {
    'equivalents': [['FIS00001', 'FIS00002']],
    'own_codes': {'TRABALHO FINAL I': 'TF1', 'TRABALHO FINAL II': 'TF2'},
}


def linha(codigo, nome, carater, creditos, *requisitos):
    linhas = ''.join(f'<br/><span>&nbsp;&nbsp;- &nbsp;{r}</span>' for r in requisitos)
    return (f'<tr class="modelo1odd"><td>{codigo}</td><td>{nome}{linhas}\n</td><td>{carater}</td>'
            f'<td>{creditos}</td><td>{creditos * 15}</td><td>0</td></tr>')


def secao(titulo, *linhas):
    return f'<div><legend>{titulo}</legend><table><tr><th>Código</th></tr>{"".join(linhas)}</table></div>'


def liberacao(codigo, *opcoes):
    return f'<tr class="modelo1even"><td>{codigo}</td><td>NOME</td><td>{"<br/>".join(f"<span>{o}</span>" for o in opcoes)}</td></tr>'


RELATORIO = ''.join((
    '<p>Liberações - Informa a disciplina que é liberada.</p>',
    '<b>Créditos Obrigatórios:</b> 16 <b>Créditos Eletivos:</b> 20 <b>Créditos Complementares:</b> 6',
    secao('Etapa 1',
          linha('MAT00001', 'CÁLCULO - A', 'Obrigatória', 6),
          linha('FIS00001', 'FÍSICA', 'Alternativa', 4),
          linha('FIS00002', 'FÍSICA EAD', 'Alternativa', 4)),
    secao('Etapa 10',
          linha('ENG00001', 'MECÂNICA', 'Obrigatória', 6,
                'FIS00001 - FÍSICA', 'e MAT00001 - CÁLCULO - A', 'ou FIS00002 - FÍSICA EAD', 'e MAT00001 - CÁLCULO - A'),
          linha('', 'TRABALHO FINAL I', 'Obrigatória', 0, 'Créditos Eletivos - 8', 'e Créditos Obrigatórios - 12'),
          linha('', 'TRABALHO FINAL II', 'Obrigatória', 0, 'TRABALHO - TRABALHO FINAL I')),
    secao('Sem Etapa',
          linha('ENG00002', 'MÁQUINAS', 'Eletiva', 4, 'ENG00001 - MECÂNICA', 'ou MAT00001 - CÁLCULO - A'),
          linha('ENG00003', 'REATORES', 'Adicional', 4, 'ENG00001 - MECÂNICA', 'ou ENG00002 - MÁQUINAS'),
          linha('ENG00004', 'MOTORES', 'Eletiva', 4, 'ENG00003 - REATORES', 'ou FIS00001 - FÍSICA', 'e ENG00002 - MÁQUINAS'),
          linha('VAERE201', 'VÍNCULO ACADÊMICO', 'Eletiva', 0)),
    secao('Liberações',
          liberacao('MAT00001', 'MAT00101 - ANTIGA', 'e MAT00102 - ANTIGA', 'ou MAT00103 - ANTIGA',
                    'ou MAT00104 - ANTIGA (<i>Até 1999/1</i>)', 'ou FIS00001 - FÍSICA'),
          liberacao('ENG00001', 'ENG00101 - ANTIGA', 'ou Ingresso até <i>2023/2</i>'),
          liberacao('FIS00001', 'Ingresso até <i>2005/2</i>')),
    secao('Docentes', '<tr class="modelo1odd"><td>01</td><td>CÁLCULO</td></tr>'),
))


class MatrizTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.matriz, cls.disciplinas, cls.avisos = converter(ler_relatorio(RELATORIO), CURSO)

    def test_obrigatorias_com_uma_de_cada_grupo_de_alternativas(self):
        self.assertEqual(self.matriz['requirements'], {'mandatory': 16, 'elective': 20, 'complementary': 6})
        self.assertEqual([(d['code'], d['semester'], d['credits']) for d in self.matriz['subjects']],
                         [('MAT00001', 1, 6), ('FIS00001', 1, 4), ('ENG00001', 10, 6), ('TF1', 10, 0), ('TF2', 10, 0)])
        self.assertNotIn('counts_as_elective', self.disciplinas['FIS00002'])

    def test_requisitos(self):
        por_codigo = {d['code']: d for d in self.matriz['subjects']}
        self.assertEqual(por_codigo['ENG00001']['prerequisites'], ['FIS00001', 'MAT00001'])
        self.assertEqual((por_codigo['TF1']['min_credits_required'], por_codigo['TF1']['min_elective_credits_required']), (12, 8))
        self.assertEqual(por_codigo['TF2']['prerequisites'], ['TF1'])

    def test_ou_fica_com_a_opcao_que_as_outras_ja_cumprem(self):
        self.assertEqual(self.disciplinas['ENG00002']['prerequisites'], ['MAT00001'])
        self.assertEqual(self.disciplinas['ENG00004']['prerequisites'], ['ENG00003'])
        # Sem uma que sirva a todos, a escolha é avisada.
        self.assertEqual([a for a in self.avisos if 'ou' in a],
                         ['ENG00003 aceita ENG00001 ou ENG00002; o app vai exigir ENG00001.',
                          'ENG00004 aceita ENG00003 ou FIS00001+ENG00002; o app vai exigir ENG00003.'])

    def test_adicional_nao_conta_como_eletiva_e_vinculo_academico_nao_entra(self):
        self.assertIs(self.disciplinas['ENG00003']['counts_as_elective'], False)
        self.assertNotIn('VAERE201', self.disciplinas)

    def test_liberacoes(self):
        # Duas antigas por uma, as com prazo e as que ainda existem não viram código antigo.
        self.assertEqual(self.disciplinas['MAT00001']['synonyms'], ['MAT00103'])
        self.assertEqual(self.disciplinas['ENG00001']['synonyms'], ['ENG00101'])
        self.assertEqual(self.matriz['entry_waivers'], {'ENG00001': '2023/2'})

    def test_para_quando_falta_uma_decisao(self):
        for falta in ('equivalents', 'own_codes'):
            with self.assertRaises(SystemExit) as erro:
                converter(ler_relatorio(RELATORIO), {**CURSO, falta: type(CURSO[falta])()})
            self.assertIn(falta, str(erro.exception))

    def test_junta_com_o_que_ja_existe(self):
        atuais = {
            'ENG00009': {'code': 'ENG00009', 'name': 'SAIU'},
            'FIS00003': {'code': 'FIS00003', 'name': 'EQUIVALENTE'},
            'MAT00001': {'code': 'MAT00001', 'name': 'NOME DO PORTAL', 'prerequisites': [], 'synonyms': ['MAT00099']},
        }
        juntas = juntar_disciplinas(atuais, self.disciplinas, ['FIS00003'])
        self.assertEqual(list(juntas)[:3], ['ENG00009', 'FIS00003', 'MAT00001'])
        self.assertIs(juntas['ENG00009']['counts_as_elective'], False)
        self.assertEqual(juntas['FIS00003'], atuais['FIS00003'])
        self.assertEqual((juntas['MAT00001']['name'], juntas['MAT00001']['synonyms']), ('NOME DO PORTAL', ['MAT00099', 'MAT00103']))

    def test_uma_disciplina_por_linha(self):
        self.assertEqual(formatar_matriz(self.matriz).count('\n    {"code"'), 5)


if __name__ == '__main__':
    unittest.main()
