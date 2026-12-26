"""python3 test_importar_turmas.py — a importação inteira, numa pasta temporária."""

import contextlib
import io
import json
import os
import tempfile
import unittest
from unittest import mock

import importar_turmas_data as importador
from test_parser_portal import PAGINA


def turma(**campos):
    return {
        'course_code': 'INF01203', 'section_code': 'A', 'semester': '2027/1', 'course_name': 'NOME ANTIGO',
        'capacity': 10, 'capacity_by_curriculum': {'ECP': 10}, 'curriculums': ['ECP'],
        'professor_name': importador.SEM_PROFESSOR, 'ministrantes': [], 'responsavel_conceito': '',
        'observacao': '', 'schedules': [], **campos}


class ImportacaoTest(unittest.TestCase):
    def setUp(self):
        temporaria = tempfile.TemporaryDirectory()
        self.addCleanup(temporaria.cleanup)
        self.pasta = os.path.join(temporaria.name, 'turmas_data')
        self.semestre = os.path.join(self.pasta, '27_1')
        self.json = os.path.join(temporaria.name, 'academic_data.json')
        os.makedirs(self.semestre)
        self.base = {
            'courses': {'cic': {}, 'ecp': {'INF01203': {
                'code': 'INF01203', 'name': 'NOME ANTIGO', 'credits': 4, 'min_credits_required': 0, 'prerequisites': ['INF01202']}}},
            'turmas': {'cic': [turma(section_code='C')], 'ecp': [turma(semester='2026/2'), turma(), turma(section_code='Z')]},
            'last_updated': 'antes', 'last_updated_by_curriculum': {},
        }
        with open(self.json, 'w', encoding='utf-8') as f:
            json.dump(self.base, f)

    def salvar(self, nome, html):
        with open(os.path.join(self.semestre, nome), 'w', encoding='utf-8') as f:
            f.write(html)

    def importar(self, *opcoes):
        """Devolve (o JSON depois da importação, o que apareceu na tela)."""
        saida = io.StringIO()
        argumentos = ['importar', '--turmas_data_dir', self.pasta, '--json_path', self.json, *opcoes]
        with mock.patch('sys.argv', argumentos), contextlib.redirect_stdout(saida):
            importador.main()
        with open(self.json, encoding='utf-8') as f:
            return json.load(f), saida.getvalue()

    def test_troca_so_as_turmas_do_semestre_e_do_curso(self):
        self.salvar('ecp.html', PAGINA)
        base, saida = self.importar()
        self.assertEqual({(t['semester'], t['section_code']) for t in base['turmas']['ecp']},
                         {('2026/2', 'A'), ('2027/1', 'A'), ('2027/1', 'B')})
        self.assertEqual(base['turmas']['cic'], self.base['turmas']['cic'])
        self.assertIn('Resumo ECP - 2027/1: 1 adicionadas | 1 alteradas | 1 removidas | 0 sem mudanças', saida)
        # Os pré-requisitos não vêm do portal: perdê-los liberaria disciplinas que o aluno não pode cursar.
        self.assertEqual(base['courses']['ecp']['INF01203'], {
            'code': 'INF01203', 'name': 'ESTRUTURAS DE DADOS', 'credits': 4, 'min_credits_required': 0, 'prerequisites': ['INF01202']})
        self.assertEqual(base['last_updated_by_curriculum'], {'ECP': '10/02/27 - 06:52'})
        self.assertEqual(base['last_updated'], '10/02/27 - 06:52')

    def test_disciplina_fora_da_matriz_entra_avisando_e_sem_contar_como_eletiva(self):
        self.base['courses']['ecp'] = {}
        with open(self.json, 'w', encoding='utf-8') as f:
            json.dump(self.base, f)
        self.salvar('ecp.html', PAGINA)
        base, saida = self.importar()
        self.assertIn('[AVISO] INF01203 (ESTRUTURAS DE DADOS) não está na matriz de ECP', saida)
        self.assertIs(base['courses']['ecp']['INF01203']['counts_as_elective'], False)

    def test_move_o_html_lido_e_so_o_rele_quando_pedido(self):
        self.salvar('ecp.html', PAGINA)
        depois, _ = self.importar()
        self.assertEqual(os.listdir(self.semestre), ['imported'])
        self.assertEqual(len(os.listdir(os.path.join(self.semestre, 'imported'))), 1)
        self.assertIn('nenhum arquivo HTML novo', self.importar()[1])
        relido, saida = self.importar('--reimport_from_imported')
        self.assertEqual(relido, depois)
        self.assertIn('Nenhuma turma mudou', saida)

    def test_pagina_de_login_salva_por_engano_nao_apaga_nada(self):
        self.salvar('ecp.html', '<p>Faça login</p>')
        base, saida = self.importar()
        self.assertEqual(base, self.base)
        self.assertIn('[AVISO] ecp.html: nenhuma turma encontrada', saida)
        self.assertEqual(os.listdir(self.semestre), ['ecp.html'])


    def test_arquivo_do_coletor_com_varios_grupos(self):
        def secao(grupo, semestre='2027/1'):
            pagina = PAGINA.replace('ENGENHARIA DA COMPUTAÇÃO', grupo)
            return f'<section class="pam-grupo"><select><option selected>{semestre}</option></select>{pagina}</section>'

        self.salvar('turmas_2027_1.html', secao('ENGENHARIA ELÉTRICA') + secao('CIÊNCIA DA COMPUTAÇÃO'))
        base, saida = self.importar()
        self.assertEqual([t['section_code'] for t in base['turmas']['cic']], ['A', 'B'])
        self.assertEqual(base['turmas']['cic'][0]['curriculums'], ['CIC'])
        # A Elétrica já foi lida como ECP: só entra quem tem curso no app.
        self.assertEqual(base['turmas']['ecp'], self.base['turmas']['ecp'])
        self.assertEqual(set(base['turmas']), {'cic', 'ecp'})
        self.assertIn('1 grupo(s) sem curso no app, ignorado(s): ENGENHARIA ELÉTRICA', saida)

        self.salvar('ecp.html', secao('ENGENHARIA DA COMPUTAÇÃO', semestre='2026/2'))
        depois, saida = self.importar()
        self.assertEqual(depois, base)
        self.assertIn('a página é de 2026/2, não de 2027/1', saida)
        self.assertIn('ecp.html', os.listdir(self.semestre))


class RegrasTest(unittest.TestCase):
    def test_nome_do_semestre(self):
        for pasta, semestre in {'26_2': '2026/2', '2027-1': '2027/1', 'rascunho': 'rascunho'}.items():
            self.assertEqual(importador.nome_do_semestre(pasta), semestre)

    def test_turma_repetida_fica_com_os_dados_mais_completos(self):
        # Sábado sem sala: descrita em texto, fica mais curta que "Sem horários definidos".
        aula = {'day_of_week': 'Sábado', 'start_time': '08:30:00', 'end_time': '11:50:00', 'room': ''}
        completa = turma(capacity=30, capacity_by_curriculum={'ECP': 30}, professor_name='ANA LIMA', ministrantes=['ANA LIMA'],
                         observacao='EAD', schedules=[aula])
        for primeira, segunda in ((turma(), completa), (completa, turma())):
            juntada = json.loads(json.dumps(primeira))
            importador.juntar_turma(juntada, segunda)
            self.assertEqual(juntada, completa)

    def test_turma_repetida_soma_os_professores(self):
        juntada = turma(professor_name='ANA LIMA', ministrantes=['ANA LIMA'])
        importador.juntar_turma(juntada, turma(professor_name='JOSÉ SÁ', ministrantes=['JOSÉ SÁ']))
        self.assertEqual(juntada['professor_name'], 'ANA LIMA e JOSÉ SÁ')


if __name__ == '__main__':
    unittest.main()
