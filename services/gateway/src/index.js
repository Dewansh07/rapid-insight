const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const morgan = require('morgan');
const rateLimit = require('express-rate-limit');
const { createProxyMiddleware } = require('http-proxy-middleware');

const app = express();

const PORT = process.env.PORT || 3000;

app.use(helmet());
app.use(cors());
app.use(morgan('dev'));

app.use(
  rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 100,
    message: {
      error: 'Too many requests, slow down.'
    }
  })
);

app.get('/health', (req, res) => {
  res.json({
    service: 'gateway',
    status: 'ok'
  });
});

app.use(
  '/schema',
  createProxyMiddleware({
    target: 'http://localhost:3001',
    changeOrigin: true,
    pathRewrite: {
      '^/schema': ''
    }
  })
);


app.use(
  '/datagen',
  createProxyMiddleware({
    target: 'http://localhost:3002',
    changeOrigin: true,
    pathRewrite: {
      '^/datagen': ''
    }
  })
);


app.use(
  '/tables',
  createProxyMiddleware({
    target: 'http://localhost:3003',
    changeOrigin: true,
    pathRewrite: {
      '^/tables': ''
    }
  })
);

app.use(
  '/reports',
  createProxyMiddleware({
    target: 'http://localhost:3004',
    changeOrigin: true,
    pathRewrite: {
      '^/reports': ''
    }
  })
);

app.use(
  '/export',
  createProxyMiddleware({
    target: 'http://localhost:3005',
    changeOrigin: true,
    pathRewrite: {
      '^/export': ''
    }
  })
);

app.listen(PORT, () => {
  console.log(`gateway running on port ${PORT}`);
});