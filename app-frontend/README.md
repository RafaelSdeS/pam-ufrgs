# Frontend — PAM - UFRGS (Página Auxiliar à Matrícula)

Esta pasta contém a interface web (Vue 3 + Vite + Vuetify) da Página Auxiliar à Matrícula na UFRGS.

Todos os dados acadêmicos e currículos ficam armazenados na pasta `src/data/` (`academic_data.json`, `ufrgs_data.json` e `ecpCurriculum.js`) e são processados diretamente pelo navegador do usuário em formato estático e local.

---

## Comandos Básicos

```bash
# Instalar as dependências do projeto
npm install

# Rodar em modo de desenvolvimento local (http://localhost:5173)
npm run dev

# Rodar os testes
npm test

# Compilar para produção (gera a pasta dist/ pronta para servidores)
npm run build

# Testar localmente a versão compilada de produção
npm run preview
```

Consulte o [README principal](../README.md) na raiz do repositório para instruções completas sobre como atualizar as turmas usando os scripts de importação e publicar o site. A arquitetura do código está descrita no [CLAUDE.md](../CLAUDE.md).
