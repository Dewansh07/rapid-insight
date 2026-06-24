const express = require('express');
const multer = require('multer');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const yaml = require('js-yaml');
const Papa = require('papaparse');
const cors = require('cors');

const app = express();
const PORT = process.env.PORT || 3001;

app.use(cors({
  origin: ['http://localhost:3090', 'http://localhost:3000'],
  methods: ['GET', 'POST', 'DELETE'],
  allowedHeaders: ['Content-Type', 'Authorization']
}));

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

function normalizeFileName(fileName) {
  return fileName
    .replace(/\.[^/.]+$/, '')
    .replace(/[^a-zA-Z0-9_]/g, '_')
    .toLowerCase();
}

function normalizeFieldName(fieldName) {
  return String(fieldName || '')
    .trim()
    .replace(/[^a-zA-Z0-9_]/g, '_')
    .replace(/^_+|_+$/g, '')
    .toLowerCase();
}

function getFileExtension(fileName) {
  return path.extname(fileName || '').toLowerCase();
}


// this is the update validate Schema function
function validateSchema(schema) {
  if (!schema || typeof schema !== 'object') {
    throw new Error('Schema must be a valid object');
  }

  if (!Array.isArray(schema.fields) || schema.fields.length === 0) {
    throw new Error('Schema fields are required');
  }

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

    if (
      field.type === 'enum' &&
      (!field.options ||
        !Array.isArray(field.options.values) ||
        field.options.values.length === 0)
    ) {
      throw new Error(`Enum field "${field.name}" must have options.values`);
    }
  }
}

function inferFieldTypeFromCsv(header, rows) {
  const sampleValues = rows
    .map((row) => row[header])
    .filter((value) => value !== undefined && value !== null && String(value).trim() !== '')
    .map((value) => String(value).trim());

  if (sampleValues.length === 0) {
    return 'string';
  }

  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  const uuidRegex =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

  if (sampleValues.every((value) => uuidRegex.test(value))) {
    return 'uuid';
  }

  if (sampleValues.every((value) => emailRegex.test(value))) {
    return 'email';
  }

  if (
    sampleValues.every((value) =>
      ['true', 'false'].includes(value.toLowerCase())
    )
  ) {
    return 'boolean';
  }

  if (sampleValues.every((value) => !Number.isNaN(Number(value)))) {
    return 'number';
  }

  if (sampleValues.every((value) => !Number.isNaN(Date.parse(value)))) {
    return 'date';
  }

  return 'string';
}

function normalizeFields(fields) {
  const usedFieldNames = new Set();

  return fields.map((field) => {
    const normalizedName = normalizeFieldName(field.name);

    if (!normalizedName) {
      throw new Error('Every field must have a valid name');
    }

    if (usedFieldNames.has(normalizedName)) {
      throw new Error(`Duplicate field name "${normalizedName}" is not allowed`);
    }

    usedFieldNames.add(normalizedName);

    return {
      ...field,
      name: normalizedName,
      type: String(field.type || '').toLowerCase()
    };
  });
}


//this is the fucntion to parse CSV files
function parseCsvToSchema(file, content) {
  const parsedCsv = Papa.parse(content, {
    header: true,
    skipEmptyLines: true
  });

  if (parsedCsv.errors && parsedCsv.errors.length > 0) {
    throw new Error(`Invalid CSV file: ${parsedCsv.errors[0].message}`);
  }

  const headers = parsedCsv.meta.fields || [];

  const validHeaders = headers
    .map((header) => String(header || '').trim())
    .filter(Boolean);

  if (validHeaders.length === 0) {
    throw new Error('CSV file must contain a header row');
  }

  const fields = validHeaders.map((header) => ({
    name: header,
    type: inferFieldTypeFromCsv(header, parsedCsv.data)
  }));

  return {
    name: normalizeFileName(file.originalname),
    fields
  };
}


//this is the main parser function
function parseUploadedSchema(file) {
  const content = file.buffer.toString('utf-8');
  const extension = getFileExtension(file.originalname);

  if (!content.trim()) {
    throw new Error('Uploaded file is empty');
  }

  if (extension === '.json') {
    try {
      return JSON.parse(content);
    } catch (error) {
      throw new Error(`Invalid JSON file: ${error.message}`);
    }
  }

  if (extension === '.yaml' || extension === '.yml') {
    try {
      const parsedYaml = yaml.load(content);

      if (!parsedYaml || typeof parsedYaml !== 'object') {
        throw new Error('YAML must contain an object');
      }

      return parsedYaml;
    } catch (error) {
      throw new Error(`Invalid YAML file: ${error.message}`);
    }
  }

  if (extension === '.csv') {
    return parseCsvToSchema(file, content);
  }

  throw new Error('Unsupported file type. Please upload a .json, .yaml, .yml, or .csv file');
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

    // const content = req.file.buffer.toString('utf-8');
    const parsedSchema = parseUploadedSchema(req.file);

    parsedSchema.fields = normalizeFields(parsedSchema.fields);

    validateSchema(parsedSchema);

    const schemaId = crypto.randomUUID();

    const sourceFormat = getFileExtension(req.file.originalname).replace('.', '');

    const normalizedSchema = {
      schema_id: schemaId,
      name: normalizeFileName(parsedSchema.name || req.file.originalname),
      original_name: req.file.originalname,
      source_format: sourceFormat,
      fields: parsedSchema.fields,
      uploaded_at: new Date().toISOString()
    };

    const filePath = path.join(schemaDir, `${schemaId}.json`);

    fs.writeFileSync(filePath, JSON.stringify(normalizedSchema, null, 2));

    res.status(201).json({
      message: 'Schema uploaded successfully',
      schema_id: schemaId,
      name: normalizedSchema.name,
      original_name: normalizedSchema.original_name,
      source_format: normalizedSchema.source_format,
      field_count: normalizedSchema.fields.length,
      fields: normalizedSchema.fields,
      uploaded_at: normalizedSchema.uploaded_at,
      schema: normalizedSchema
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
            original_name: schema.original_name || null,
            source_format: schema.source_format || null,
            field_count: Array.isArray(schema.fields) ? schema.fields.length : 0,
            fields: Array.isArray(schema.fields) ? schema.fields : [],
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
  try {
    const filePath = path.join(schemaDir, `${req.params.id}.json`);

    if (!fs.existsSync(filePath)) {
      return res.status(404).json({
        error: 'Schema not found'
      });
    }

    const schema = JSON.parse(fs.readFileSync(filePath, 'utf-8'));

    res.json(schema);
  } catch (error) {
    res.status(500).json({
      error: error.message
    });
  }
});

app.use((error, req, res, next) => {
  if (error instanceof multer.MulterError) {
    return res.status(400).json({
      error: error.message
    });
  }

  res.status(500).json({
    error: error.message || 'Internal server error'
  });
});

app.listen(PORT, () => {
  console.log(`schema-service running on port ${PORT}`);
});