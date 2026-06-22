const express = require('express');
const multer = require('multer');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const app = express();
const PORT = process.env.PORT || 3001;

app.use(express.json());

const schemaDir = path.join(__dirname, '..', 'schemas');

if (!fs.existsSync(schemaDir)) {
  fs.mkdirSync(schemaDir, { recursive: true });
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 5 * 1024 * 1024
  }
});

function normalizeFileName(fileName) {
  return fileName
    .replace(/\.[^/.]+$/, '')
    .replace(/[^a-zA-Z0-9_]/g, '_')
    .toLowerCase();
}

function validateSchema(schema) {
  if (!Array.isArray(schema.fields) || schema.fields.length === 0) {
    throw new Error('Schema fields are required');
  }

  const allowedTypes = [
    'string',
    'number',
    'boolean',
    'date',
    'email',
    'uuid',
    'enum',
    'address'
  ];

  for (const field of schema.fields) {
    if (!field.name) {
      throw new Error('Every field must have a name');
    }

    if (!field.type) {
      throw new Error(`Field ${field.name} must have a type`);
    }

    if (!allowedTypes.includes(field.type)) {
      throw new Error(`Invalid type "${field.type}" for field "${field.name}"`);
    }
  }
}

app.get('/health', (req, res) => {
  res.json({
    service: 'schema-service',
    status: 'ok'
  });
});

app.post('/upload', upload.single('schema'), (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({
        error: 'No schema file uploaded'
      });
    }

    const content = req.file.buffer.toString('utf-8');
    const parsedSchema = JSON.parse(content);

    validateSchema(parsedSchema);

    const schemaId = crypto.randomUUID();

    const normalizedSchema = {
      schema_id: schemaId,
      name: normalizeFileName(parsedSchema.name || req.file.originalname),
      original_name: req.file.originalname,
      fields: parsedSchema.fields,
      uploaded_at: new Date().toISOString()
    };

    const filePath = path.join(schemaDir, `${schemaId}.json`);

    fs.writeFileSync(filePath, JSON.stringify(normalizedSchema, null, 2));

    res.status(201).json({
      message: 'Schema uploaded successfully',
      schema_id: schemaId,
      name: normalizedSchema.name,
      field_count: normalizedSchema.fields.length
    });
  } catch (error) {
    res.status(400).json({
      error: error.message
    });
  }
});

app.get('/list', (req, res) => {
  try {
    if (!fs.existsSync(schemaDir)) {
      fs.mkdirSync(schemaDir, { recursive: true });
    }

    const files = fs.readdirSync(schemaDir);

    const schemas = files
      .filter((file) => file.endsWith('.json'))
      .map((file) => {
        try {
          const content = fs.readFileSync(path.join(schemaDir, file), 'utf-8');
          const schema = JSON.parse(content);

          return {
            schema_id: schema.schema_id || file.replace('.json', ''),
            name: schema.name || schema.original_name || 'unknown_schema',
            field_count: Array.isArray(schema.fields) ? schema.fields.length : 0,
            uploaded_at: schema.uploaded_at || null
          };
        } catch (error) {
          return null;
        }
      })
      .filter(Boolean);

    res.json({
      count: schemas.length,
      schemas
    });
  } catch (error) {
    res.status(500).json({
      error: error.message
    });
  }
});

app.get('/:id', (req, res) => {
  const filePath = path.join(schemaDir, `${req.params.id}.json`);

  if (!fs.existsSync(filePath)) {
    return res.status(404).json({
      error: 'Schema not found'
    });
  }

  const schema = JSON.parse(fs.readFileSync(filePath, 'utf-8'));

  res.json(schema);
});

app.listen(PORT, () => {
  console.log(`schema-service running on port ${PORT}`);
});