// Every broker of the app. Adding one = its folder here (and in data-adapters/src/brokers/) plus one entry below.
import { registerBrokerModule } from './registry'
import { upstox } from './upstox'
import { navia } from './navia'
import { flattrade } from './flattrade'

for (const m of [upstox, navia, flattrade]) registerBrokerModule(m)
