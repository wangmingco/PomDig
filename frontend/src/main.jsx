import React from 'react';
import { createRoot } from 'react-dom/client';
import { ReactFlowProvider } from '@xyflow/react';

// 必须在业务样式之前引入，否则节点/边/控件样式会缺失。
import '@xyflow/react/dist/style.css';
import './style.css';

import App from './App';

createRoot(document.getElementById('root')).render(
  <ReactFlowProvider>
    <App />
  </ReactFlowProvider>,
);
