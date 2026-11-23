import '@testing-library/jest-dom/vitest'
import 'fake-indexeddb/auto'
import { cleanup, configure } from '@testing-library/react'
import { afterEach } from 'vitest'

// As esperas assíncronas assumem máquina ociosa; com carga (CI, várias suítes em paralelo) 1 s é pouco.
configure({ asyncUtilTimeout: 5000 })

afterEach(() => cleanup())
