// Database connection pool using mysql2/promise and .env variables
const mysql = require('mysql2/promise');
require('dotenv').config();

const pool = mysql.createPool({
  host: process.env.DB_HOST || 'localhost',
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || '',
  database: process.env.DB_NAME || 'smartscribe',
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0,
  // Return DATE columns as YYYY-MM-DD strings so timezone shifts do not change exam dates
  dateStrings: true
});

module.exports = pool;
