import { expect, test } from 'bun:test'
import { network } from '../src/worker/network'

test('as tentativas de senha contam por endereço no IPv4 e por bloco /64 no IPv6', () => {
  expect(network('203.0.113.7')).toBe('203.0.113.7')
  expect(network('2001:db8:1:2:aaaa:bbbb:cccc:dddd')).toBe('2001:db8:1:2')
  expect(network('2001:db8:1:2::9')).toBe('2001:db8:1:2')
  expect(network('2001:db8::9')).toBe('2001:db8:0:0')
  expect(network('::1')).toBe('0:0:0:0')
})
