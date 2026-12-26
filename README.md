<img src="app-frontend/public/logo-nome.svg" alt="PAM" height="80">

# PAM - UFRGS (Página Auxiliar à Matrícula)

**Site: https://rafaelsdes.github.io/pam-ufrgs/**

Este é um portal auxiliar ao processo de matrícula de estudantes de graduação da UFRGS, no momento, restrito aos cursos de Ciência da Computação, Engenharia de Computação e Engenharia Elétrica (esta em teste: nenhum aluno do curso conferiu os dados ainda). Acessas agora uma página estática, tudo o que é feito é processado localmente no seu dispositivo, com uma exceção: ao usar o Assistente de IA, sua pergunta e suas disciplinas concluídas, dispensadas e desejadas são enviadas para serviços externos (Cloudflare e Groq) que geram a resposta. Fora isso, seus dados não saem do navegador.

A **PAM - UFRGS** nasceu para anestesiar a dor que o indivíduo que vos escreve sentia (e projetava em seus colegas) ao tentar montar uma grade de horários razoável numa virada de semestre. A opção de geração oferecida pelo portal de serviços oficial deixava a desejar em usabilidade, o que forçava alguém interessado a montar *manualmente* suas grades, tendo que alternar constantemente entre a página de turmas oferecidas e o seu editor de planilhas de preferência.

Essa dor era tamanha que eu fui capaz de convencer dois grupos de pessoas distintos a orientarem trabalhos de disciplina em torno dela. No entanto, em ambos os casos, o cerne teve de ser degenerado para atender às especificações dos trabalhos. Na disciplina que então era chamada de Técnicas de Construção de Programas, em razão da tecnologia utilizada e dificuldade de distribuição. E depois, em Engenharia de Software, em razão da complexidade mínima, que era excessiva. O primeiro destes trabalhos ([acessível aqui](https://github.com/SW-Engineering-Courses-Karina-Kohl/tcp-20252-final-grupo_07)) é um predecessor espiritual. E o segundo ([acessível aqui](https://github.com/MagnusLazuta/PMA-portal-de-matricula-auxiliar)), teve seu código usado como base para este projeto. A adaptação do trabalho de disciplina para este projeto foi feita com auxílio de LLMs.

Este repositório é uma continuação independente do [projeto original de vkveiga](https://github.com/vkveiga/pam-ufrgs), autor do texto acima.

Na hora de **gerar a grade**, dá para marcar disciplinas como opcionais (entram só se couberem), indicar o turno e os professores preferidos, bloquear horários e ordenar as opções por dias de aula, janelas ou horário de início. A cada disciplina marcada, a tela já mostra quantas grades são possíveis ou o que impede. As opções aparecem em miniatura, para comparar de relance, e o **câmpus** de cada aula (Vale, Centro, Saúde) fica em destaque, com um filtro para ter pelo menos 1h quando é preciso trocar de câmpus no mesmo dia.

Além da geração de horários, a PAM também oferece uma **Previsão de Formatura**: a partir das disciplinas já cursadas, ela projeta um plano semestre a semestre até a conclusão do curso, respeitando pré-requisitos, limites de crédito e créditos eletivos pendentes, e permite salvar e ajustar esse plano. Dá também para simular o efeito de uma reprovação na data da formatura.

Durante a matrícula e o semestre, as **Grades Salvas** ajudam com:

- **Plano B**: o que cabe no lugar de uma turma que lotou.
- **Aviso de mudança**: horário, sala ou professor diferentes desde que a grade foi salva.
- **Minha grade**: a grade em que você se matriculou, com as aulas do dia na tela inicial e controle de faltas (25% da carga horária; confirme com o professor).
- **Compartilhar**: um link que leva só o curso, o semestre e as turmas da grade.
- **Exportar** para PDF ou para a agenda (.ics).

Os dados ficam salvos só no navegador. Para trocar de computador ou guardar uma cópia, use **Exportar Dados** e **Importar Dados** no menu lateral.

---

## Projetos Relacionados

Aqui estão alguns outros projetos similares que merecem destaque, embora nenhum deles pareça ter o código aberto:

- **[UFRGS Schedule](https://schedule.arthurpadilha.com/)**: Precedeu o nosso projeto (embora não a ideia em si) e oferece uma solução para o mesmo problema.
- **[Mindles](https://mindles.lucina.dev/)**: Surgiu depois, mas apresenta uma execução superior em muitas partes e oferece suporte a todos os cursos da UFRGS.

---

## Estrutura do Projeto

- `app-frontend/`: Código do aplicativo web.
- `turmas_data/`: Pasta onde ficam armazenadas as informações das turmas separadas por semestre.
- `coletar_turmas.js`: Script que o navegador roda no Portal do Aluno para baixar as turmas.
- `importar_turmas_data.py`: Script Python que lê os arquivos HTML do Portal do Aluno e atualiza a base de dados do aplicativo. A leitura do HTML fica em `parser_portal.py`.
- `importar_matriz.py`: Script Python que lê o relatório oficial da matriz de um curso e atualiza obrigatórias, eletivas e pré-requisitos.
- `ai-worker/`: Worker (Cloudflare) que faz a ponte entre o Assistente de IA e a Groq.

---

## Como atualizar as turmas de um novo semestre

Para atualizar as disciplinas e vagas com os dados do Portal do Aluno da UFRGS, siga estes passos:

1. Baixe as turmas do Portal do Aluno:
   - Entre no Portal do Aluno da UFRGS e abra **Matrícula → Horários e Vagas por Grupo de Matrícula**.
   - Abra o console do navegador (F12, aba **Console**), cole o conteúdo de `coletar_turmas.js` e aperte Enter. Se o Firefox bloquear a colagem, digite `allow pasting` (sem Enter) e cole de novo.
   - Confirme o semestre e os grupos. Os sugeridos são os cursos que o app tem; vazio baixa todos, com uma pausa entre um e outro. O script usa o login que já está aberto, não vê a senha e não leva dados do aluno.
   - Coloque o arquivo baixado (`turmas_2027_1.html`) na pasta do semestre em `turmas_data/` (por exemplo: `turmas_data/27_1/`).

   Também dá para salvar à mão a página de cada grupo (Ctrl+S) e colocar na mesma pasta. Confira antes o **Período Letivo**: páginas de outro semestre são ignoradas.

2. Instale a dependência do script (só na primeira vez):
   ```bash
   pip install beautifulsoup4
   ```

3. Rode o script de importação:
   ```bash
   ./importar_turmas.sh
   ```
   Ou diretamente via Python:
   ```bash
   python3 importar_turmas_data.py
   ```
   O script lerá os arquivos HTML, mostrará na tela o que mudou e atualizará o arquivo `app-frontend/src/data/academic_data.json`. Os HTMLs processados serão movidos para a pasta `imported/`. O app passa a usar o semestre mais recente importado automaticamente.

4. **Informe o período de aulas (opcional):** acrescente o início e o fim do semestre, do [calendário oficial](https://www.ufrgs.br/prograd/datas-academicas/), em `OFFICIAL_SEMESTER_DATES`, no arquivo `app-frontend/src/services/dataService.js`. Com isso, a tela inicial sabe quando não há aula e o .ics já vem com as datas.

---

## Como atualizar a matriz de um curso ou acrescentar outro

1. Curso novo: acrescente a entrada dele em `app-frontend/src/data/courses.json`, com o nome do grupo de matrícula como o Portal escreve (`portal_group`) e o endereço do relatório da matriz (`report`).
2. Abra o endereço de `report` com `&periodo=2027012` no fim (o exemplo é 2027/1) e salve a página (Ctrl+S).
3. Rode o importador da matriz e confira na tela o que mudou:
   ```bash
   python3 importar_matriz.py ELE ~/Downloads/relatorio.html
   ```
   Se faltar uma decisão, ele para e diz qual: dar um código a uma atividade que não tem (`own_codes`) ou escolher a sugerida entre disciplinas alternativas (`equivalents`).
4. Importe as turmas, como na seção anterior.
5. Curso novo: classifique as disciplinas em `courseDifficulty.js` e confira os prefixos em `courseCampus.js`. O `npm test` diz quais faltam na dificuldade. Acrescente também o grupo aos sugeridos em `coletar_turmas.js`, os nomes curtos das disciplinas da 2ª etapa em `Landing.vue` (`SHORT_NAMES`) e o nome do curso nos textos deste README e do `app-frontend/index.html`. Enquanto ninguém do curso tiver conferido os dados, deixe `"beta": true`.

---

## Como executar ou fazer o deploy da aplicação

### Para rodar no seu computador

1. Entre na pasta do frontend:
   ```bash
   cd app-frontend
   ```
2. Instale as dependências:
   ```bash
   npm install
   ```
3. Inicie o servidor local:
   ```bash
   npm run dev
   ```
   Acesse a aplicação no navegador em: `http://localhost:5173`

   Isso já é suficiente para usar geração de grade, matriz curricular, previsão de formatura, exportação em PDF/.ics etc. O **Assistente de IA** é a exceção: ele depende de um worker próprio (`ai-worker/`, feito para Cloudflare Workers) com uma chave da Groq configurada como secret, e de um `app-frontend/.env` apontando `VITE_AI_WORKER_URL` para esse worker. Sem isso, o resto do app funciona normalmente e só o assistente retorna erro de configuração ausente. As origens que podem chamar o worker ficam em `ALLOWED_ORIGIN` (`ai-worker/wrangler.toml`), separadas por vírgula.

### Para publicar

O site fica em https://rafaelsdes.github.io/pam-ufrgs/. Todo push na `master` roda os testes e, se passarem, publica a versão nova no GitHub Pages (`.github/workflows/ci.yml`). Para atualizar as turmas no ar, basta importar, fazer commit do `academic_data.json` e dar push.

O worker do Assistente de IA é publicado à parte, com `npx wrangler deploy` dentro de `ai-worker/`.

### Para publicar em outro servidor

A nossa aplicação gera arquivos estáticos (HTML, CSS e JavaScript), não precisando de servidor por trás.

1. Dentro da pasta `app-frontend`, gere a versão final:
   ```bash
   npm run build
   ```
2. A pasta `app-frontend/dist/` será criada com todos os arquivos prontos.
3. Copie todo o conteúdo de `dist/` para a sua hospedagem.
4. Para usar o Assistente de IA, inclua o endereço do site em `ALLOWED_ORIGIN` no seu worker.
