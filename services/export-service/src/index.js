const express = require('express');

const app = express();
const PORT = process.env.PORT || 3005;

app.get('/health', (req, res) => {
  res.json({
    service: 'export-service',
    status: 'ok'
  });
});

app.listen(PORT, () => {
  console.log(`export-service running on port ${PORT}`);
});