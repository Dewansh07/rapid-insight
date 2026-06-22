const express = require('express');
const axios = require('axios');
const { faker } = require('@faker-js/faker');

const app = express();
const PORT = process.env.PORT || 3002;

const SCHEMA_SERVICE_URL = process.env.SCHEMA_SERVICE_URL || 'http://localhost:3001';

app.use(express.json());

app.get('/health', (req, res) => {
  res.json({
    service: 'datagen-service',
    status: 'ok'
  });
});

async function getSchema(schemaId) {
  const response = await axios.get(`${SCHEMA_SERVICE_URL}/${schemaId}`);
  return response.data;
}

function generateValue(field) {
  switch (field.type) {
    case 'uuid':
      return faker.string.uuid();

    case 'string':
      return faker.person.fullName();

    case 'email':
      return faker.internet.email();

    case 'number':
      return faker.number.float({
        min: field.options?.min || 1,
        max: field.options?.max || 10000,
        fractionDigits: 2
      });

    case 'boolean':
      return faker.datatype.boolean();

    case 'date':
      return faker.date
        .between({
          from: new Date('2020-01-01'),
          to: new Date()
        })
        .toISOString();

    case 'enum':
      return faker.helpers.arrayElement(field.options?.values || ['value1', 'value2']);

    case 'address':
      return faker.location.streetAddress();

    default:
      return faker.lorem.word();
  }
}

function generateRows(schema, count) {
  const rows = [];

  for (let i = 0; i < count; i++) {
    const row = {};

    schema.fields.forEach((field) => {
      row[field.name] = generateValue(field);
    });

    rows.push(row);
  }

  return rows;
}

app.get('/preview/:schema_id', async (req, res) => {
  try {
    const schema = await getSchema(req.params.schema_id);
    const rows = generateRows(schema, 10);

    res.json({
      schema_id: schema.schema_id,
      schema_name: schema.name,
      rows_generated: rows.length,
      preview: rows
    });
  } catch (error) {
    res.status(500).json({
      error: error.message
    });
  }
});

app.post('/:schema_id', async (req, res) => {
  try {
    const schema = await getSchema(req.params.schema_id);

    const requestedRows = Number(req.body.rows || 100);

    if (Number.isNaN(requestedRows) || requestedRows <= 0) {
      return res.status(400).json({
        error: 'rows must be a positive number'
      });
    }

    const rowCount = Math.min(requestedRows, 10000);

    const rows = generateRows(schema, rowCount);

    res.json({
      schema_id: schema.schema_id,
      schema_name: schema.name,
      rows_generated: rows.length,
      data: rows
    });
  } catch (error) {
    res.status(500).json({
      error: error.message
    });
  }
});

app.listen(PORT, () => {
  console.log(`datagen-service running on port ${PORT}`);
});