import { useCallback, useEffect } from 'react'
import Box from '@mui/material/Box'
import CircularProgress from '@mui/material/CircularProgress'
import Typography from '@mui/material/Typography'
import Button from '@mui/material/Button'
import useMediaQuery from '@mui/material/useMediaQuery'
import { useTranslation } from 'react-i18next'
import { useMenuStore, retryMenu } from '../stores/menuStore.js'
import { useOrderStore } from '../stores/orderStore.js'
import { useTable } from '../hooks/useTable.js'
import { getSocket } from '../hooks/useSocket.js'
import { useReconnect } from '../hooks/useReconnect.js'
import MenuPanel from './order/MenuPanel.js'
import CartPanel from './order/CartPanel.js'

export default function OrderView() {
  const { t } = useTranslation()
  const isLandscape = useMediaQuery('(orientation: landscape)')
  const { snapshot, loading: menuLoading, error: menuError, fetch: fetchMenu, setSnapshot } = useMenuStore()
  const { setTableId } = useOrderStore()
  const { table, loading: tableLoading, error: tableError, isTokenMode } = useTable()

  useEffect(() => { void fetchMenu() }, []) // eslint-disable-line react-hooks/exhaustive-deps

  // Keep the menu live when management updates it mid-service.
  useEffect(() => {
    const socket = getSocket()
    socket.emit('view:join', { room: 'management' })
    socket.on('menu:updated', setSnapshot)
    return () => {
      socket.off('menu:updated', setSnapshot)
      socket.emit('view:leave', { room: 'management' })
    }
  }, [setSnapshot])

  // Room membership is lost when the server restarts or the connection drops. Re-join and
  // re-fetch so sold-out and archived options still reach this screen afterwards.
  useReconnect(useCallback(() => {
    getSocket().emit('view:join', { room: 'management' })
    void useMenuStore.getState().refresh()
  }, []))

  // QR mode: lock the store's tableId to the resolved table
  useEffect(() => {
    if (table) setTableId(table.id)
  }, [table?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  if (menuLoading || tableLoading) {
    return (
      <Box sx={{ display: 'flex', justifyContent: 'center', alignItems: 'center', height: '100vh' }}>
        <CircularProgress />
      </Box>
    )
  }

  if (tableError) {
    return (
      <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', height: '100vh', gap: 2, p: 4 }}>
        <Typography variant="h6" color="error">{tableError}</Typography>
        <Typography color="text.secondary" textAlign="center">
          {t('order.qrExpired')}
        </Typography>
      </Box>
    )
  }

  if (menuError) {
    return (
      <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', height: '100vh', gap: 2, p: 4 }}>
        <Typography variant="h6" color="error">{t('order.menuUnavailable')}</Typography>
        <Typography color="text.secondary">{menuError}</Typography>
        <Button variant="contained" onClick={() => void retryMenu()} sx={{ minHeight: 48 }}>
          {t('order.tryAgain')}
        </Button>
      </Box>
    )
  }

  return (
    <Box
      sx={{
        display: 'flex',
        flexDirection: isLandscape ? 'row' : 'column',
        height: '100vh',
        overflow: 'hidden',
      }}
    >
      <Box sx={{ flex: 1, minWidth: 0, minHeight: 0, overflow: 'hidden' }}>
        {snapshot && <MenuPanel />}
      </Box>

      <Box
        sx={{
          flexShrink: 0,
          width: isLandscape ? 360 : '100%',
          height: isLandscape ? '100%' : '45%',
          overflow: 'hidden',
          borderLeft: isLandscape ? 1 : 0,
          borderTop: isLandscape ? 0 : 1,
          borderColor: 'divider',
        }}
      >
        <CartPanel tableFromToken={table} isTokenMode={isTokenMode} />
      </Box>
    </Box>
  )
}
