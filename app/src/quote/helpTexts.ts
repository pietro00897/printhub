/** Ajudas curtas dos campos de preço (orçamento e Config > Custos). */
export const FAILURE_HELP = 'Falhas 10% = de cada 10 peças, 1 dá errado e você imprime de novo.'
export const MARGIN_HELP = 'Margem 60% = o lucro é 60% do custo.'
export const SHIPPING_HELP = 'Repassado ao cliente sem margem.'

/** Nome acessível do campo de acabamento (o atalho "Incluir acabamento" da placa procura por ele). */
export const LABOR_MINUTES_LABEL = 'Acabamento, em minutos por unidade'

/** Horas → minutos com uma casa (0,3 h = 18 min; 1/3 h = 20 min), sem o ruído do ponto flutuante. */
export const hoursToMinutes = (h: number) => Math.round(h * 600) / 10
export const minutesToHours = (min: number) => min / 60
