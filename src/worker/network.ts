/**
 * De onde vem uma tentativa de senha. No IPv6, cada casa recebe um bloco /64 inteiro: sem agrupar,
 * a mesma pessoa trocaria de endereço a cada erro e bloquearia a sala para quem sabe a senha.
 */
export function network(ip: string): string {
  if (!ip.includes(':')) return ip
  const [left = [], right] = ip.split('::').map((part) => part.split(':').filter(Boolean))
  const zeros = right ? Array<string>(Math.max(0, 8 - left.length - right.length)).fill('0') : []
  return [...left, ...zeros, ...(right ?? [])].slice(0, 4).join(':')
}
