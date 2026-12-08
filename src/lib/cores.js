// Paleta única da Central UGW. Nasce das cores da Contingência e cada cor tem UM significado no app inteiro:
// Agenda, Minhas Anotações e Erros do Leona usam a mesma cor para a mesma ideia.
//   postit = fundo de post-it (texto escuro) · dot = bolinha da legenda · chip = etiqueta sobre fundo escuro
export const PALETA = {
  vermelho: { nome: 'Vermelho', origem: 'Desconectados', significado: 'Problema ou erro', postit: 'bg-red-300', dot: 'bg-red-500', chip: 'bg-red-500/15 text-red-200 ring-red-500/40' },
  laranja: { nome: 'Laranja', origem: 'Em Análise', significado: 'Prazo, compromisso ou algo esperando', postit: 'bg-orange-300', dot: 'bg-orange-500', chip: 'bg-orange-500/15 text-orange-200 ring-orange-500/40' },
  amarelo: { nome: 'Amarelo', origem: 'Restrição', significado: 'Atenção ou aviso', postit: 'bg-yellow-200', dot: 'bg-yellow-400', chip: 'bg-yellow-400/15 text-yellow-200 ring-yellow-400/40' },
  verde: { nome: 'Verde', origem: 'ChipFlow', significado: 'Dinheiro e resultados', postit: 'bg-green-300', dot: 'bg-green-500', chip: 'bg-green-500/15 text-green-200 ring-green-500/40' },
  azul: { nome: 'Azul', origem: 'Chips Fortes', significado: 'Ação e aprendizado', postit: 'bg-blue-300', dot: 'bg-blue-500', chip: 'bg-blue-500/15 text-blue-200 ring-blue-500/40' },
  roxo: { nome: 'Roxo', origem: 'Leona', significado: 'Leona, sistema e fluxos', postit: 'bg-purple-300', dot: 'bg-purple-500', chip: 'bg-purple-500/15 text-purple-200 ring-purple-500/40' },
  teal: { nome: 'Verde-água', origem: 'Quebra Galho', significado: 'Ideia ou alternativa', postit: 'bg-teal-300', dot: 'bg-teal-400', chip: 'bg-teal-400/15 text-teal-200 ring-teal-400/40' },
  rosa: { nome: 'Rosa', origem: 'Vistos Hoje', significado: 'Lead, pessoa ou contato', postit: 'bg-pink-300', dot: 'bg-pink-500', chip: 'bg-pink-500/15 text-pink-200 ring-pink-500/40' },
  branco: { nome: 'Branco', origem: 'Reposição', significado: 'Neutro: review, teste e outros', postit: 'bg-white', dot: 'bg-white', chip: 'bg-white/5 text-slate-300 ring-white/20' },
}

/** monta um item de legenda a partir de uma cor da paleta: { key, label, icon, porque, cor } → com cls/dot/chip */
export const comCor = ({ cor, ...item }) => ({ ...item, cor, cls: PALETA[cor].postit, dot: PALETA[cor].dot, chip: PALETA[cor].chip })
