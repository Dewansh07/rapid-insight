const express = require('express');
const axios = require('axios');
const { Pool } = require('pg');
const format = require('pg-format');

const app = express();
const PORT = process.env.PORT || 3003;

const SCHEMA_SERVICE_URL = process.env.SCHEMA_SERVICE_URL || 'http://localhost:3001';

app.use(express.json({ limit: '20mb' }));

const pool = new Pool({
  connectionString:
    process.env.DATABASE_URL ||
    'postgresql://postgres:dev_password@localhost:5432/rapidinsight'
});

const typeMap = {
  string: 'VARCHAR(255)',
  email: 'VARCHAR(255)',
  number: 'NUMERIC(12,2)',
  date: 'TIMESTAMP',
  uuid: 'UUID',
  boolean: 'BOOLEAN',
  enum: 'VARCHAR(100)',
  address: 'TEXT'
};

function validateIdentifier(identifier) {
  return /^[a-zA-Z_][a-zA-Z0-9_]{0,62}$/.test(identifier);
}

async function getSchema(schemaId) {
  const response = await axios.get(`${SCHEMA_SERVICE_URL}/${schemaId}`);
  return response.data;
}

function buildCreateTable(schema) {
  if (!validateIdentifier(schema.name)) {
    throw new Error('Invalid table name');
  }

  const columns = schema.fields.map((field) => {
    if (!validateIdentifier(field.name)) {
      throw new Error(`Invalid column name: ${field.name}`);
    }

    const pgType = typeMap[field.type];

    if (!pgType) {
      throw new Error(`Unsupported field type: ${field.type}`);
    }

    let columnSql = `${format('%I', field.name)} ${pgType}`;

    if (field.type === 'enum' && field.options?.values?.length) {
      const values = field.options.values
        .map((value) => format('%L', value))
        .join(', ');

      columnSql += ` CHECK (${format('%I', field.name)} IN (${values}))`;
    }

    return columnSql;
  });

  return `
    CREATE TABLE IF NOT EXISTS ${format('%I', schema.name)} (
      id SERIAL PRIMARY KEY,
      ${columns.join(',\n      ')}
    );
  `;
}

async function createTable(schema) {
  const ddl = buildCreateTable(schema);
  await pool.query(ddl);
  return ddl;
}

async function insertRows(schema, rows) {
  if (!Array.isArray(rows) || rows.length === 0) {
    return 0;
  }

  const columns = schema.fields.map((field) => field.name);

  const values = rows.map((row) => {
    return columns.map((column) => row[column]);
  });

  const columnSql = columns.map((column) => format('%I', column)).join(', ');

  const sql = format(
    'INSERT INTO %I (%s) VALUES %L',
    schema.name,
    columnSql,
    values
  );

  await pool.query(sql);

  return rows.length;
}

app.get('/health', (req, res) => {
  res.json({
    service: 'table-service',
    status: 'ok'
  });
});

app.post('/create/:schema_id', async (req, res) => {
  try {
    const schema = await getSchema(req.params.schema_id);

    await createTable(schema);

    res.json({
      message: 'Table created successfully',
      table: schema.name
    });
  } catch (error) {
    res.status(500).json({
      error: error.message
    });
  }
});

app.post('/insert/:schema_id', async (req, res) => {
  try {
    const schema = await getSchema(req.params.schema_id);

    const inserted = await insertRows(schema, req.body.rows);

    res.json({
      message: 'Rows inserted successfully',
      table: schema.name,
      inserted
    });
  } catch (error) {
    res.status(500).json({
      error: error.message
    });
  }
});

app.post('/build/:schema_id', async (req, res) => {
  try {
    const schema = await getSchema(req.params.schema_id);

    await createTable(schema);

    const inserted = await insertRows(schema, req.body.rows);

    res.json({
      message: 'Table build completed successfully',
      table: schema.name,
      inserted
    });
  } catch (error) {
    res.status(500).json({
      error: error.message
    });
  }
});

app.delete('/:schema_id', async (req, res) => {
  try {
    const schema = await getSchema(req.params.schema_id);

    await pool.query(format('DROP TABLE IF EXISTS %I', schema.name));

    res.json({
      message: 'Table dropped successfully',
      table: schema.name
    });
  } catch (error) {
    res.status(500).json({
      error: error.message
    });
  }
});

app.listen(PORT, () => {
  console.log(`table-service running on port ${PORT}`);
});