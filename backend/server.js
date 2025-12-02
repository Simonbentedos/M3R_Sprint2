const express = require('express');
const cors = require('cors');
const dotenv = require('dotenv');
const { Pool } = require('pg');
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');

dotenv.config();

const app = express();
const PORT = process.env.PORT || 5000;
const JWT_SECRET = process.env.JWT_SECRET || 'dev-secret-change-me';

// Middleware
app.use(cors());
app.use(express.json());

// TESTING API ENDPOINTS
app.use(cors());
app.use(express.json());

app.get('/api', (req, res) => {
  res.json({ status: 'ok', message: 'API is running' });
});

app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', time: new Date().toISOString() });
});

// PostgreSQL pool with improved configuration
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  max: 20, // Maximum number of clients in the pool
  idleTimeoutMillis: 30000, // Close idle clients after 30 seconds
  connectionTimeoutMillis: 2000, // Return an error after 2 seconds if connection could not be established
});

// Handle pool errors
pool.on('error', (err, client) => {
  console.error('Unexpected error on idle client', err);
  process.exit(-1);
});

// Helper: auth middleware
const authenticate = (req, res, next) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Authorization header missing' });
  }
  const token = authHeader.split(' ')[1];
  try {
    const payload = jwt.verify(token, JWT_SECRET);
    req.user = { userId: payload.userId };
    next();
  } catch (err) {
    return res.status(401).json({ error: 'Invalid or expired token' });
  }
};

// Auth routes
app.post('/api/auth/signup', async (req, res) => {
  try {
    const { username, email, password, mobile_no } = req.body;
    if (!username || !email || !password) {
      return res.status(400).json({ error: 'Username, email and password are required' });
    }

    const existing = await pool.query(
      'SELECT user_id FROM user_profile WHERE email = $1',
      [email]
    );
    if (existing.rows.length > 0) {
      return res.status(409).json({ error: 'Email already registered' });
    }

    const hashed = await bcrypt.hash(password, 10);
    const insertResult = await pool.query(
      `INSERT INTO user_profile (username, email, mobile_no, password)
       VALUES ($1, $2, $3, $4)
       RETURNING user_id, username, email`,
      [username, email, mobile_no || null, hashed]
    );

    const user = insertResult.rows[0];
    
    // Create default account for new user with proper account name
    const accountType = req.body.account_type || 'cash';
    const accountName = accountType === 'default' ? 'Default Account' : 
                       accountType === 'cash' ? 'Cash Account' :
                       accountType === 'bank' ? 'Bank Account' :
                       accountType === 'credit' ? 'Credit Account' : 'Default Account';
    
    await pool.query(
      `INSERT INTO account (user_id, account_name, account_type, balance)
       VALUES ($1, $2, $3, 0)`,
      [user.user_id, accountName, accountType === 'default' ? 'cash' : accountType]
    );
    
    const token = jwt.sign({ userId: user.user_id }, JWT_SECRET, { expiresIn: '7d' });

    res.status(201).json({
      token,
      user: {
        user_id: user.user_id,
        username: user.username,
        email: user.email,
      },
    });
  } catch (error) {
    console.error('Error during signup:', error);
    res.status(500).json({ error: 'Failed to sign up' });
  }
});

app.post('/api/auth/login', async (req, res) => {
  try {
    const { email, password } = req.body;
    console.log('Login attempt for:', email);
    if (!email || !password) {
      return res.status(400).json({ error: 'Email and password are required' });
    }

    const result = await pool.query(
      'SELECT user_id, username, email, password FROM user_profile WHERE email = $1',
      [email]
    );
    if (result.rows.length === 0) {
      return res.status(401).json({ error: 'Invalid credentials' });
    }

    const user = result.rows[0];
    const ok = await bcrypt.compare(password, user.password);
    if (!ok) {
      return res.status(401).json({ error: 'Invalid credentials' });
    }

    const token = jwt.sign({ userId: user.user_id }, JWT_SECRET, { expiresIn: '7d' });
    res.json({
      token,
      user: {
        user_id: user.user_id,
        username: user.username,
        email: user.email,
      },
    });
  } catch (error) {
    console.error('Error during login:', error);
    res.status(500).json({ error: 'Failed to login' });
  }
});

// Get dashboard metrics
app.get('/api/dashboard/metrics', authenticate, async (req, res) => {
  try {
    const { userId } = req.user;
    const now = new Date();
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
    const nextMonthStart = new Date(now.getFullYear(), now.getMonth() + 1, 1);

    const { rows } = await pool.query(
      `SELECT transaction_type, amount
       FROM transaction t
       JOIN account a ON t.account_id = a.account_id
       WHERE a.user_id = $1
         AND t.transaction_date >= $2
         AND t.transaction_date < $3`,
      [userId, monthStart, nextMonthStart]
    );

    let totalIncome = 0;
    let totalExpenses = 0;
    rows.forEach((t) => {
      const amt = Number(t.amount || 0);
      if (t.transaction_type === 'income') totalIncome += amt;
      else if (t.transaction_type === 'expense') totalExpenses += amt;
  });

    res.json({
      totalIncome,
      totalExpenses,
      balance: totalIncome - totalExpenses,
      transactions: rows.length,
    });
  } catch (error) {
    console.error('Error fetching dashboard metrics:', error);
    res.status(500).json({ error: 'Failed to fetch dashboard metrics' });
  }
});

// Get monthly budget summary
app.get('/api/dashboard/budget', authenticate, async (req, res) => {
  try {
    const { userId } = req.user;
    const now = new Date();
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
    const nextMonthStart = new Date(now.getFullYear(), now.getMonth() + 1, 1);

    // Get active budgets for current month
    const budgetResult = await pool.query(
      `SELECT COALESCE(SUM(b.amount_limit), 0) AS total_budget
       FROM budget b
       WHERE b.user_id = $1
         AND b.start_date <= $2
         AND b.end_date >= $2`,
      [userId, now]
    );

    // Calculate spent from transactions that match budget categories and date ranges
    const spentResult = await pool.query(
      `SELECT COALESCE(SUM(t.amount), 0) AS total_spent
       FROM transaction t
       JOIN account a ON t.account_id = a.account_id
       JOIN budget b ON t.category_id = b.category_id
       WHERE a.user_id = $1
         AND t.transaction_type = 'expense'
         AND t.transaction_date >= $2
         AND t.transaction_date < $3
         AND t.transaction_date >= b.start_date
         AND t.transaction_date <= b.end_date
         AND b.user_id = $1`,
      [userId, monthStart, nextMonthStart]
    );

    const budget = Number(budgetResult.rows[0].total_budget || 0);
    const spent = Number(spentResult.rows[0].total_spent || 0);
    const remaining = budget - spent;
    const percentage = budget > 0 ? (spent / budget) * 100 : 0;

    res.json({
      budget,
      spent,
      remaining,
      percentage: Math.min(percentage, 100),
    });
  } catch (error) {
    console.error('Error fetching budget summary:', error);
    res.status(500).json({ error: 'Failed to fetch budget summary' });
  }
});

// Get top spending categories
app.get('/api/dashboard/categories', authenticate, async (req, res) => {
  try {
    const { userId } = req.user;
    const now = new Date();
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
    const nextMonthStart = new Date(now.getFullYear(), now.getMonth() + 1, 1);

    const { rows } = await pool.query(
      `SELECT c.category_name AS name, COALESCE(SUM(t.amount),0) AS total
       FROM transaction t
       JOIN category c ON t.category_id = c.category_id
       JOIN account a ON t.account_id = a.account_id
       WHERE a.user_id = $1
         AND t.transaction_type = 'expense'
         AND t.transaction_date >= $2
         AND t.transaction_date < $3
       GROUP BY c.category_name
       ORDER BY total DESC
       LIMIT 5`,
      [userId, monthStart, nextMonthStart]
    );

    res.json(rows);
  } catch (error) {
    console.error('Error fetching categories:', error);
    res.status(500).json({ error: 'Failed to fetch categories' });
  }
});

// Get all transactions with filters
app.get('/api/transactions', authenticate, async (req, res) => {
  try {
    const { userId } = req.user;
    const { type, category, search, sortBy } = req.query;

    const params = [userId];
    let where = 'a.user_id = $1';

    if (type && type !== 'all') {
      params.push(type);
      where += ` AND t.transaction_type = $${params.length}`;
    }

    if (category && category !== 'all') {
      params.push(category);
      where += ` AND c.category_name = $${params.length}`;
    }

    if (search) {
      params.push(`%${search}%`);
      const idx = params.length;
      where += ` AND (c.category_name ILIKE $${idx} OR t.note ILIKE $${idx})`;
    }

    const orderBy =
      sortBy === 'amount' ? 't.amount DESC' : 't.transaction_date DESC';

    const { rows } = await pool.query(
      `SELECT t.transaction_id AS id,
              t.amount,
              t.transaction_type AS type,
              t.transaction_date AS date,
              COALESCE(t.note, '') AS description,
              c.category_name AS category,
              a.account_name
       FROM transaction t
       JOIN account a ON t.account_id = a.account_id
       LEFT JOIN category c ON t.category_id = c.category_id
       WHERE ${where}
       ORDER BY ${orderBy}`,
      params
    );

    res.json(rows);
  } catch (error) {
    console.error('Error fetching transactions:', error);
    res.status(500).json({ error: 'Failed to fetch transactions' });
  }
});

// Export transactions as CSV (local backup)
app.get('/api/transactions/export', authenticate, async (req, res) => {
  try {
    const { userId } = req.user;
    const { rows } = await pool.query(
      `SELECT t.transaction_id,
              t.transaction_date,
              t.transaction_type,
              t.amount,
              t.note,
              c.category_name,
              a.account_name
       FROM transaction t
       JOIN account a ON t.account_id = a.account_id
       LEFT JOIN category c ON t.category_id = c.category_id
       WHERE a.user_id = $1
       ORDER BY t.transaction_date DESC`,
      [userId]
    );

    const header = [
      'transaction_id',
      'transaction_date',
      'transaction_type',
      'amount',
      'note',
      'category',
      'account',
    ];

    const lines = rows.map((r) =>
      [
        r.transaction_id,
        r.transaction_date.toISOString().slice(0, 10),
        r.transaction_type,
        Number(r.amount || 0).toFixed(2),
        (r.note || '').replace(/"/g, '""'),
        (r.category_name || '').replace(/"/g, '""'),
        (r.account_name || '').replace(/"/g, '""'),
      ]
        .map((v) => `"${v}"`)
        .join(',')
    );

    const csv = [header.join(','), ...lines].join('\n');

    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', 'attachment; filename="transactions.csv"');
    res.send(csv);
  } catch (error) {
    console.error('Error exporting transactions:', error);
    res.status(500).json({ error: 'Failed to export transactions' });
  }
});

// Get user accounts
app.get('/api/accounts', authenticate, async (req, res) => {
  try {
    const { userId } = req.user;
    const { rows } = await pool.query(
      `SELECT account_id, account_name, account_type, balance
       FROM account
       WHERE user_id = $1
       ORDER BY account_id`,
      [userId]
    );
    res.json(rows);
  } catch (error) {
    console.error('Error fetching accounts:', error);
    res.status(500).json({ error: 'Failed to fetch accounts' });
  }
});

// Create transaction
app.post('/api/transactions', authenticate, async (req, res) => {
  try {
    const { userId } = req.user;
    const { type, amount, category, description, date, account_id, budget_category_id } = req.body;
    
    if (!amount || amount <= 0) {
      return res.status(400).json({ error: 'Amount must be greater than 0' });
    }
    
    if (!date) {
      return res.status(400).json({ error: 'Date is required' });
    }

    // Get or create account
    let accountId = account_id;
    if (!accountId) {
      // Use first account or create default
      let account = await pool.query(
        'SELECT account_id, account_name FROM account WHERE user_id = $1 ORDER BY account_id LIMIT 1',
        [userId]
      );
      if (account.rows.length === 0) {
        account = await pool.query(
          `INSERT INTO account (user_id, account_name, account_type, balance)
           VALUES ($1, $2, $3, 0)
           RETURNING account_id, account_name`,
          [userId, 'Default Account', 'cash']
        );
      }
      accountId = account.rows[0].account_id;
    } else {
      // Verify account belongs to user
      const accountCheck = await pool.query(
        'SELECT account_id FROM account WHERE account_id = $1 AND user_id = $2',
        [accountId, userId]
      );
      if (accountCheck.rows.length === 0) {
        return res.status(403).json({ error: 'Invalid account' });
      }
    }

    // Ensure category exists. If none provided, use or create an 'Uncategorized' category.
    let categoryId = null;
    const categoryName = category && category.trim() ? category : 'Uncategorized';
    let cat = await pool.query(
      'SELECT category_id FROM category WHERE user_id = $1 AND category_name = $2',
      [userId, categoryName]
    );
    if (cat.rows.length === 0) {
      cat = await pool.query(
        `INSERT INTO category (user_id, category_name, category_type)
         VALUES ($1, $2, $3)
         RETURNING category_id`,
        [userId, categoryName, type === 'income' ? 'income' : 'expense']
      );
    }
    categoryId = cat.rows[0].category_id;

    // Ensure description is properly saved (not null if provided)
    const noteValue = description && description.trim() ? description.trim() : null;

    const insert = await pool.query(
      `INSERT INTO transaction (account_id, category_id, amount, transaction_type, transaction_date, note)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING transaction_id AS id, amount, transaction_type AS type, transaction_date AS date, note AS description`,
      [accountId, categoryId, amount, type, date, noteValue]
    );

    res.status(201).json(insert.rows[0]);
  } catch (error) {
    console.error('Error creating transaction:', error);
    res.status(500).json({ error: 'Failed to create transaction', details: error.message });
  }
});

// Update transaction
app.put('/api/transactions/:id', authenticate, async (req, res) => {
  try {
    const { userId } = req.user;
    const transactionId = Number(req.params.id);
    const { type, amount, category, description, date, account_id } = req.body;

    if (!transactionId || Number.isNaN(transactionId)) {
      return res.status(400).json({ error: 'Invalid transaction id' });
    }

    if (!amount || amount <= 0) {
      return res.status(400).json({ error: 'Amount must be greater than 0' });
    }

    if (!date) {
      return res.status(400).json({ error: 'Date is required' });
    }

    // Ensure the transaction belongs to the user
    const existingTx = await pool.query(
      `SELECT t.transaction_id, t.account_id
       FROM transaction t
       JOIN account a ON t.account_id = a.account_id
       WHERE t.transaction_id = $1 AND a.user_id = $2`,
      [transactionId, userId]
    );

    if (existingTx.rows.length === 0) {
      return res.status(404).json({ error: 'Transaction not found' });
    }

    // Determine account
    let accountId = account_id || existingTx.rows[0].account_id;

    // Verify or adjust account
    const accountCheck = await pool.query(
      'SELECT account_id FROM account WHERE account_id = $1 AND user_id = $2',
      [accountId, userId]
    );
    if (accountCheck.rows.length === 0) {
      // Fallback to an existing account for user
      const fallback = await pool.query(
        'SELECT account_id FROM account WHERE user_id = $1 ORDER BY account_id LIMIT 1',
        [userId]
      );
      if (fallback.rows.length === 0) {
        const created = await pool.query(
          `INSERT INTO account (user_id, account_name, account_type, balance)
           VALUES ($1, $2, $3, 0)
           RETURNING account_id`,
          [userId, 'Default Account', 'cash']
        );
        accountId = created.rows[0].account_id;
      } else {
        accountId = fallback.rows[0].account_id;
      }
    }

    // Ensure category exists
    let categoryId = null;
    const categoryName = category && category.trim() ? category : 'Uncategorized';
    let cat = await pool.query(
      'SELECT category_id FROM category WHERE user_id = $1 AND category_name = $2',
      [userId, categoryName]
    );
    if (cat.rows.length === 0) {
      cat = await pool.query(
        `INSERT INTO category (user_id, category_name, category_type)
         VALUES ($1, $2, $3)
         RETURNING category_id`,
        [userId, categoryName, type === 'income' ? 'income' : 'expense']
      );
    }
    categoryId = cat.rows[0].category_id;

    const noteValue = description && description.trim() ? description.trim() : null;

    const updated = await pool.query(
      `UPDATE transaction
       SET account_id = $1,
           category_id = $2,
           amount = $3,
           transaction_type = $4,
           transaction_date = $5,
           note = $6
       WHERE transaction_id = $7
       RETURNING transaction_id AS id, amount, transaction_type AS type, transaction_date AS date, note AS description`,
      [accountId, categoryId, amount, type, date, noteValue, transactionId]
    );

    res.json(updated.rows[0]);
  } catch (error) {
    console.error('Error updating transaction:', error);
    res.status(500).json({ error: 'Failed to update transaction', details: error.message });
  }
});

// Delete transaction
app.delete('/api/transactions/:id', authenticate, async (req, res) => {
  try {
    const { userId } = req.user;
    const transactionId = Number(req.params.id);

    if (!transactionId || Number.isNaN(transactionId)) {
      return res.status(400).json({ error: 'Invalid transaction id' });
    }

    // Ensure the transaction belongs to the user
    const existingTx = await pool.query(
      `SELECT t.transaction_id
       FROM transaction t
       JOIN account a ON t.account_id = a.account_id
       WHERE t.transaction_id = $1 AND a.user_id = $2`,
      [transactionId, userId]
    );

    if (existingTx.rows.length === 0) {
      return res.status(404).json({ error: 'Transaction not found' });
    }

    await pool.query('DELETE FROM transaction WHERE transaction_id = $1', [transactionId]);

    res.status(204).send();
  } catch (error) {
    console.error('Error deleting transaction:', error);
    res.status(500).json({ error: 'Failed to delete transaction', details: error.message });
  }
});

// Get user categories
app.get('/api/categories', authenticate, async (req, res) => {
  try {
    const { userId } = req.user;
    const { type } = req.query; // Optional filter: 'expense' or 'income'
    
    let query = `SELECT category_id, category_name, category_type, description
                 FROM category
                 WHERE user_id = $1`;
    const params = [userId];
    
    // Filter by category type if specified (case-insensitive)
    if (type) {
      const normalizedType = type.toLowerCase().trim();
      if (normalizedType === 'expense' || normalizedType === 'income') {
        query += ` AND LOWER(TRIM(category_type)) = $2`;
        params.push(normalizedType);
      }
    }
    
    query += ` ORDER BY category_name`;
    
    const { rows } = await pool.query(query, params);
    res.json(rows);
  } catch (error) {
    console.error('Error fetching categories:', error);
    res.status(500).json({ error: 'Failed to fetch categories' });
  }
});

// Budget planning routes (used by Budget Planning page)
app.get('/api/budgets', authenticate, async (req, res) => {
  try {
    const { userId } = req.user;
    const { rows } = await pool.query(
      `SELECT b.budget_id,
              b.amount_limit,
              b.start_date,
              b.end_date,
              c.category_name,
              c.category_type,
              c.description,
              COALESCE(
                (SELECT SUM(t.amount)
                 FROM transaction t
                 JOIN account a ON t.account_id = a.account_id
                 WHERE t.category_id = b.category_id
                   AND t.transaction_type = 'expense'
                   AND t.transaction_date >= b.start_date
                   AND t.transaction_date <= b.end_date
                   AND a.user_id = $1
                ), 0
              ) AS spent
       FROM budget b
       JOIN category c ON b.category_id = c.category_id
       WHERE b.user_id = $1
       ORDER BY b.start_date DESC`,
      [userId]
    );

    res.json(rows);
  } catch (error) {
    console.error('Error fetching budgets:', error);
    res.status(500).json({ error: 'Failed to fetch budgets' });
  }
});

// Check for overlapping budgets
app.get('/api/budgets/check-overlap', authenticate, async (req, res) => {
  try {
    const { userId } = req.user;
    const { category_name, start_date, end_date } = req.query;

    if (!category_name || !start_date || !end_date) {
      return res.json({ hasOverlap: false });
    }

    // Get category_id
    const catResult = await pool.query(
      'SELECT category_id FROM category WHERE user_id = $1 AND category_name = $2',
      [userId, category_name]
    );

    if (catResult.rows.length === 0) {
      return res.json({ hasOverlap: false });
    }

    const categoryId = catResult.rows[0].category_id;

    // Check for overlapping budgets
    const overlapResult = await pool.query(
      `SELECT COUNT(*) as count
       FROM budget
       WHERE user_id = $1
         AND category_id = $2
         AND (
           (start_date <= $3 AND end_date >= $3)
           OR (start_date <= $4 AND end_date >= $4)
           OR (start_date >= $3 AND end_date <= $4)
         )`,
      [userId, categoryId, start_date, end_date]
    );

    const hasOverlap = parseInt(overlapResult.rows[0].count) > 0;
    res.json({ hasOverlap });
  } catch (error) {
    console.error('Error checking budget overlap:', error);
    res.status(500).json({ error: 'Failed to check budget overlap' });
  }
});

// Get upcoming budgets for dashboard reminders (current month only)
app.get('/api/dashboard/upcoming', authenticate, async (req, res) => {
  try {
    const { userId } = req.user;
    const now = new Date();
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
    const monthEnd = new Date(now.getFullYear(), now.getMonth() + 1, 0);

    const { rows } = await pool.query(
      `SELECT b.budget_id AS id,
              c.category_name AS title,
              b.amount_limit AS amount_limit,
              b.end_date AS due_date,
              COALESCE(
                (SELECT SUM(t.amount)
                 FROM transaction t
                 JOIN account a ON t.account_id = a.account_id
                 WHERE t.category_id = b.category_id
                   AND t.transaction_type = 'expense'
                   AND t.transaction_date >= b.start_date
                   AND t.transaction_date <= b.end_date
                   AND a.user_id = $1
                ), 0
              ) AS spent
       FROM budget b
       JOIN category c ON b.category_id = c.category_id
       WHERE b.user_id = $1
         AND b.start_date <= $2
         AND b.end_date >= $2
         AND (
           (b.start_date >= $3 AND b.start_date <= $4)
           OR (b.end_date >= $3 AND b.end_date <= $4)
           OR (b.start_date <= $3 AND b.end_date >= $4)
         )
       ORDER BY b.end_date ASC
       LIMIT 5`,
      [userId, now, monthStart, monthEnd]
    );

    res.json(rows);
  } catch (error) {
    console.error('Error fetching upcoming budgets:', error);
    res.status(500).json({ error: 'Failed to fetch upcoming budgets' });
  }
});

app.post('/api/budgets', authenticate, async (req, res) => {
  try {
    const { userId } = req.user;
    const { category_name, amount_limit, category_type, start_date, end_date, description } =
      req.body;

    if (!category_name || !amount_limit || !start_date || !end_date) {
      return res.status(400).json({ error: 'Category name, amount limit, start date, and end date are required' });
    }

    if (new Date(start_date) > new Date(end_date)) {
      return res.status(400).json({ error: 'Start date must be before end date' });
    }

    // Check if category exists, create it if it doesn't (for predefined expense categories)
    let cat = await pool.query(
      'SELECT category_id FROM category WHERE user_id = $1 AND category_name = $2',
      [userId, category_name]
    );
    
    if (cat.rows.length === 0) {
      // Create the category if it doesn't exist (for predefined expense categories)
      cat = await pool.query(
        `INSERT INTO category (user_id, category_name, category_type)
         VALUES ($1, $2, $3)
         RETURNING category_id`,
        [userId, category_name, category_type || 'expense']
      );
    }

    const categoryId = cat.rows[0].category_id;

    // Check for overlapping budgets
    const overlapCheck = await pool.query(
      `SELECT COUNT(*) as count
       FROM budget
       WHERE user_id = $1
         AND category_id = $2
         AND (
           (start_date <= $3 AND end_date >= $3)
           OR (start_date <= $4 AND end_date >= $4)
           OR (start_date >= $3 AND end_date <= $4)
         )`,
      [userId, categoryId, start_date, end_date]
    );

    if (parseInt(overlapCheck.rows[0].count) > 0) {
      return res.status(400).json({ error: 'A budget for this category already exists in the selected date range' });
    }

    // Update category description if provided
    if (description && description.trim()) {
      await pool.query(
        `UPDATE category SET description = $1 WHERE category_id = $2`,
        [description.trim(), categoryId]
      );
    }

    const insert = await pool.query(
      `INSERT INTO budget (user_id, category_id, amount_limit, start_date, end_date)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING budget_id`,
      [userId, categoryId, amount_limit, start_date, end_date]
    );

    res.status(201).json({ budget_id: insert.rows[0].budget_id });
  } catch (error) {
    console.error('Error creating budget:', error);
    res.status(500).json({ error: 'Failed to create budget', details: error.message });
  }
});

// Update budget
app.put('/api/budgets/:id', authenticate, async (req, res) => {
  try {
    const { userId } = req.user;
    const budgetId = Number(req.params.id);
    const { category_name, amount_limit, category_type, start_date, end_date, description } =
      req.body;

    if (!budgetId || Number.isNaN(budgetId)) {
      return res.status(400).json({ error: 'Invalid budget id' });
    }

    if (!category_name || !amount_limit || !start_date || !end_date) {
      return res.status(400).json({ error: 'Category name, amount limit, start date, and end date are required' });
    }

    if (new Date(start_date) > new Date(end_date)) {
      return res.status(400).json({ error: 'Start date must be before end date' });
    }

    // Ensure budget belongs to user
    const existingBudget = await pool.query(
      `SELECT budget_id, category_id
       FROM budget
       WHERE budget_id = $1 AND user_id = $2`,
      [budgetId, userId]
    );

    if (existingBudget.rows.length === 0) {
      return res.status(404).json({ error: 'Budget not found' });
    }

    // Check or create category
    let cat = await pool.query(
      'SELECT category_id FROM category WHERE user_id = $1 AND category_name = $2',
      [userId, category_name]
    );

    if (cat.rows.length === 0) {
      cat = await pool.query(
        `INSERT INTO category (user_id, category_name, category_type)
         VALUES ($1, $2, $3)
         RETURNING category_id`,
        [userId, category_name, category_type || 'expense']
      );
    }

    const categoryId = cat.rows[0].category_id;

    // Check for overlapping budgets (excluding this budget)
    const overlapCheck = await pool.query(
      `SELECT COUNT(*) as count
       FROM budget
       WHERE user_id = $1
         AND category_id = $2
         AND budget_id <> $3
         AND (
           (start_date <= $4 AND end_date >= $4)
           OR (start_date <= $5 AND end_date >= $5)
           OR (start_date >= $4 AND end_date <= $5)
         )`,
      [userId, categoryId, budgetId, start_date, end_date]
    );

    if (parseInt(overlapCheck.rows[0].count) > 0) {
      return res.status(400).json({ error: 'A budget for this category already exists in the selected date range' });
    }

    // Update category description if provided
    if (description && description.trim()) {
      await pool.query(
        `UPDATE category SET description = $1 WHERE category_id = $2`,
        [description.trim(), categoryId]
      );
    }

    const updated = await pool.query(
      `UPDATE budget
       SET category_id = $1,
           amount_limit = $2,
           start_date = $3,
           end_date = $4
       WHERE budget_id = $5 AND user_id = $6
       RETURNING budget_id`,
      [categoryId, amount_limit, start_date, end_date, budgetId, userId]
    );

    res.json({ budget_id: updated.rows[0].budget_id });
  } catch (error) {
    console.error('Error updating budget:', error);
    res.status(500).json({ error: 'Failed to update budget', details: error.message });
  }
});

// Delete budget
app.delete('/api/budgets/:id', authenticate, async (req, res) => {
  try {
    const { userId } = req.user;
    const budgetId = Number(req.params.id);

    if (!budgetId || Number.isNaN(budgetId)) {
      return res.status(400).json({ error: 'Invalid budget id' });
    }

    // Ensure budget belongs to user
    const existingBudget = await pool.query(
      `SELECT budget_id
       FROM budget
       WHERE budget_id = $1 AND user_id = $2`,
      [budgetId, userId]
    );

    if (existingBudget.rows.length === 0) {
      return res.status(404).json({ error: 'Budget not found' });
    }

    await pool.query('DELETE FROM budget WHERE budget_id = $1', [budgetId]);

    res.status(204).send();
  } catch (error) {
    console.error('Error deleting budget:', error);
    res.status(500).json({ error: 'Failed to delete budget', details: error.message });
  }
});

// Reports endpoints
app.get('/api/reports/monthly', authenticate, async (req, res) => {
  try {
    const { userId } = req.user;
    const { month, year } = req.query;
    const targetYear = Number(year) || new Date().getFullYear();
    const targetMonth = Number(month) || new Date().getMonth() + 1;

    const start = new Date(targetYear, targetMonth - 1, 1);
    const end = new Date(targetYear, targetMonth, 1);

    const { rows } = await pool.query(
      `SELECT t.amount,
              t.transaction_type,
              t.transaction_date,
              c.category_name
       FROM transaction t
       JOIN account a ON t.account_id = a.account_id
       LEFT JOIN category c ON t.category_id = c.category_id
       WHERE a.user_id = $1
         AND t.transaction_date >= $2
         AND t.transaction_date < $3`,
      [userId, start, end]
    );

    let income = 0;
    let expenses = 0;
    const categoryTotals = {};
    const dailyTrend = {};

    rows.forEach((t) => {
      const amt = Number(t.amount || 0);
      if (t.transaction_type === 'income') income += amt;
      if (t.transaction_type === 'expense') {
        expenses += amt;
        const cat = t.category_name || 'Uncategorized';
        categoryTotals[cat] = (categoryTotals[cat] || 0) + amt;
        const day = new Date(t.transaction_date).getDate();
        dailyTrend[day] = (dailyTrend[day] || 0) + amt;
      }
    });

    res.json({
      income,
      expenses,
      netBalance: income - expenses,
      transactions: rows.length,
      categories: Object.entries(categoryTotals).map(([name, total]) => ({
        name,
        total,
      })),
      dailyTrend: Object.entries(dailyTrend).map(([day, amount]) => ({
        day: Number(day),
        amount,
      })),
    });
  } catch (error) {
    console.error('Error fetching monthly reports:', error);
    res.status(500).json({ error: 'Failed to fetch monthly reports' });
  }
});

app.get('/api/reports/yearly', authenticate, async (req, res) => {
  try {
    const { userId } = req.user;
    const { year } = req.query;
    const targetYear = Number(year) || new Date().getFullYear();

    const start = new Date(targetYear, 0, 1);
    const end = new Date(targetYear + 1, 0, 1);

    const { rows } = await pool.query(
      `SELECT t.amount,
              t.transaction_type,
              t.transaction_date
       FROM transaction t
       JOIN account a ON t.account_id = a.account_id
       WHERE a.user_id = $1
         AND t.transaction_date >= $2
         AND t.transaction_date < $3`,
      [userId, start, end]
    );

    const income = Array(12).fill(0);
    const expenses = Array(12).fill(0);

    rows.forEach((t) => {
      const month = new Date(t.transaction_date).getMonth();
      const amt = Number(t.amount || 0);
      if (t.transaction_type === 'income') income[month] += amt;
      else if (t.transaction_type === 'expense') expenses[month] += amt;
    });

    res.json({ income, expenses });
  } catch (error) {
    console.error('Error fetching yearly reports:', error);
    res.status(500).json({ error: 'Failed to fetch yearly reports' });
  }
});

// Graceful shutdown
process.on('SIGTERM', () => {
  console.log('SIGTERM signal received: closing HTTP server');
  pool.end(() => {
    console.log('Database pool closed');
    process.exit(0);
  });
});

process.on('SIGINT', () => {
  console.log('SIGINT signal received: closing HTTP server');
  pool.end(() => {
    console.log('Database pool closed');
    process.exit(0);
  });
});

app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});
