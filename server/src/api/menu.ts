import { Router } from 'express'
import { getMenuSnapshot } from '../services/menu.service.js'

const router = Router()

router.get('/', async (_req, res) => {
  try {
    res.json({ data: await getMenuSnapshot() })
  } catch {
    res.status(500).json({ error: 'Internal server error', code: 'DB_ERROR' })
  }
})

export default router
