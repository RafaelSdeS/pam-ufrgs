/*
 * Baixa as turmas do Portal do Aluno para o importador da PAM (como usar: README).
 *
 * Roda no console do navegador, na página "Horários e Vagas por Grupo de Matrícula", com o aluno já
 * logado: não pede nem guarda senha. O arquivo leva só as tabelas de turmas, sem dados do aluno.
 */
(async () => {
  const PAUSA_MS = 3000 // uma página por vez e sem pressa: o portal é de todos
  const MAX_FALHAS = 3 // sessão expirada ou portal mudado: parar em vez de insistir

  const abrir = async campos => {
    const resposta = await fetch(location.href, campos && { method: 'POST', body: new URLSearchParams(campos) })
    if (!resposta.ok) throw new Error(`o portal respondeu ${resposta.status}`)
    const html = new TextDecoder('windows-1252').decode(await resposta.arrayBuffer())
    return new DOMParser().parseFromString(html, 'text/html')
  }

  // O texto fica como o portal escreveu, para dar o mesmo resultado que a página salva à mão. As tags
  // também: sem elas, o número de créditos se misturaria ao nome da sala.
  const limparCelula = celula => {
    celula.querySelectorAll('*').forEach(el => [...el.attributes].forEach(a => el.removeAttribute(a.name)))
    return `<td>${celula.innerHTML.replace(/\s*\n\s*/g, ' ').trim()}</td>`
  }
  const lerLinhas = pagina => [...pagina.querySelectorAll('table.modelo1 tr')]
    .map(tr => [...tr.cells].slice(0, 10)) // depois dos professores só há links de planos de ensino
    .filter(celulas => celulas.length === 10)
    .map(celulas => `<tr>${celulas.map(limparCelula).join('')}</tr>`)

  const todos = [...(await abrir()).querySelectorAll('#selecionado option')].filter(o => o.value !== '0')
  if (!todos.length) {
    alert('Não achei a lista de grupos. Entre no Portal do Aluno e abra "Horários e Vagas por Grupo de Matrícula".')
    return
  }

  const daquiADoisMeses = new Date(Date.now() + 60 * 24 * 60 * 60 * 1000)
  const semestre = prompt('Semestre:', `${daquiADoisMeses.getFullYear()}/${daquiADoisMeses.getMonth() < 6 ? 1 : 2}`)?.trim()
  if (!semestre) return
  if (!/^\d{4}\/[12]$/.test(semestre)) return alert(`Semestre inválido: ${semestre}. Use o formato 2027/1.`)
  const escolha = prompt('Grupos, separados por ponto e vírgula (vazio = todos):', 'CIÊNCIA DA COMPUTAÇÃO; ENGENHARIA DA COMPUTAÇÃO; ENGENHARIA ELÉTRICA')
  if (escolha === null) return
  const pedidos = escolha.split(';').map(nome => nome.trim().toUpperCase()).filter(Boolean)
  const nomeDe = opcao => opcao.textContent.trim()
  const desconhecidos = pedidos.filter(nome => !todos.some(o => nomeDe(o).toUpperCase() === nome))
  if (desconhecidos.length) return alert(`Grupo não encontrado: ${desconhecidos.join('; ')}`)
  const grupos = pedidos.length ? todos.filter(o => pedidos.includes(nomeDe(o).toUpperCase())) : todos

  const secoes = []
  const vazios = []
  const falhas = []
  for (const [i, opcao] of grupos.entries()) {
    if (i) await new Promise(resolve => setTimeout(resolve, PAUSA_MS))
    console.log(`${i + 1}/${grupos.length} ${nomeDe(opcao)}`)
    try {
      const pagina = await abrir({ PL: semestre.replace('/', '0') + '2', selecionado: opcao.value })
      const grupo = pagina.querySelector('input[name=selecionado]')?.value
      const periodo = pagina.querySelector('select[name=PL] option[selected]')?.textContent.trim()
      if (grupo !== opcao.value || periodo !== semestre) throw new Error('veio outra página (a sessão expirou?)')
      const linhas = lerLinhas(pagina)
      if (linhas.length < 2) { // só o cabeçalho
        vazios.push(nomeDe(opcao))
        continue
      }
      const situacao = pagina.body.textContent.match(/Situação em [\d/]+\s*-\s*[\d:]+/)?.[0] || ''
      secoes.push(`<section class="pam-grupo"><p>Grupo de Matrícula: <b>${opcao.innerHTML.trim()}</b></p>`
        + `<select><option selected>${semestre}</option></select><p>${situacao}</p>`
        + `<table class="modelo1">${linhas.join('\n')}</table></section>`)
    } catch (erro) {
      falhas.push(`${nomeDe(opcao)}: ${erro.message}`)
      if (falhas.length === MAX_FALHAS) break
    }
  }

  if (secoes.length) {
    const link = document.createElement('a')
    link.href = URL.createObjectURL(new Blob([`<meta charset="utf-8">\n${secoes.join('\n')}`], { type: 'text/html' }))
    link.download = `turmas_${semestre.replace('/', '_')}.html`
    link.click()
  }
  console.log('Sem turmas:', vazios, 'Falhas:', falhas)
  alert([
    `${secoes.length} de ${grupos.length} grupos com turmas em ${semestre}.`,
    vazios.length && `Sem turmas: ${vazios.length} (a lista está no console).`,
    falhas.length && `Falhas:\n${falhas.join('\n')}`,
    falhas.length === MAX_FALHAS && 'Parei por causa das falhas: recarregue a página, confira o login e tente de novo.'
  ].filter(Boolean).join('\n'))
})()
