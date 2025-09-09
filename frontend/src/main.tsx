import React from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import OrderCreator from './pages/OrderCreator'   // 相对路径，从 src 开始写 ./pages/...

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <OrderCreator />
  </React.StrictMode>
)
