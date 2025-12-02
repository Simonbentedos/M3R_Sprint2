import React, { useState, useEffect } from 'react';
import axios from 'axios';
import './Reminders.css';
import AddReminderModal from '../components/AddReminderModal';
import EditBudgetModal from '../components/EditBudgetModal';
import { useAuth } from '../context/AuthContext';
import { formatCurrency, CURRENCY } from '../utils/format';

const API_URL = process.env.REACT_APP_API_URL || 'http://localhost:5000/api';

const categories = [
  'Food & Dining',
  'Shopping',
  'Transportation',
  'Bills & Utilities',
  'Entertainment',
  'Healthcare',
  'Education',
  'Travel',
  'Other'
];

const Reminders = () => {
  const { token } = useAuth();
  const [budgets, setBudgets] = useState([]);
  const [showModal, setShowModal] = useState(false);
  const [loading, setLoading] = useState(true);
  const [editingBudget, setEditingBudget] = useState(null);

  useEffect(() => {
    fetchBudgets();
  }, []);

  const fetchBudgets = async () => {
    try {
      setLoading(true);
      const response = await axios.get(`${API_URL}/budgets`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      setBudgets(response.data || []);
    } catch (error) {
      console.error('Error fetching reminders:', error);
    } finally {
      setLoading(false);
    }
  };

  const handleBudgetSaved = () => {
    setShowModal(false);
    fetchBudgets();
  };

  const activeBudgets = budgets || [];
  const totalBudget = activeBudgets.reduce((sum, b) => sum + parseFloat(b.amount_limit || 0), 0);
  const totalSpent = activeBudgets.reduce((sum, b) => sum + parseFloat(b.spent || 0), 0);

  const formatDate = (dateString) => {
    const date = new Date(dateString);
    return date.toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric'
    });
  };

  if (loading) {
    return <div className="loading">Loading...</div>;
  }

  return (
    <div className="reminders-page">
      <div className="reminders-header">
        <div>
          <h2 className="page-title">Budget Planning</h2>
          <p className="page-subtitle">Set monthly budgets by category and track your spending against them</p>
        </div>
        <button className="btn-primary" onClick={() => setShowModal(true)}>
          <span>+</span> Add Budget
        </button>
      </div>

      <div className="reminders-metrics">
        <MetricCard title="Active Budgets" value={activeBudgets.length.toString()} icon={null} />
        <MetricCard title="Total Budget" value={`${CURRENCY}${formatCurrency(totalBudget)}`} color="orange" icon={null} />
        <MetricCard title="Total Spent" value={`${CURRENCY}${formatCurrency(totalSpent)}`} icon={null} />
      </div>

      <div className="reminders-list-container">
        <div className="reminders-list-header">
          <h3 className="list-title">
            Active Budgets
          </h3>
        </div>
        {activeBudgets.length === 0 ? (
          <div className="empty-state">
            <p className="empty-message">No active budgets.</p>
            <button className="btn-secondary" onClick={() => setShowModal(true)}>
              <span>+</span> Add Your First Budget
            </button>
          </div>
        ) : (
          <div className="reminders-list">
            {activeBudgets.map((budget) => {
              const spent = parseFloat(budget.spent || 0);
              const limit = parseFloat(budget.amount_limit || 0);
              const isOverLimit = spent > limit;
              const isWithinLimit = spent <= limit && limit > 0;
              const statusLabel = isOverLimit ? 'Over Limit' : isWithinLimit ? 'Within Limit' : 'No Limit';
              const statusClass = isOverLimit ? 'status-over' : 'status-within';

              return (
                <div key={budget.budget_id} className="reminder-item">
                  <div className="reminder-info">
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <span className="reminder-title">{budget.category_name}</span>
                      <span
                        className={`budget-status ${statusClass}`}
                        style={{
                          fontSize: '0.75rem',
                          padding: '2px 8px',
                          borderRadius: '12px',
                          fontWeight: '600',
                          backgroundColor: isOverLimit ? '#fee' : '#efe',
                          color: isOverLimit ? '#c33' : '#3c3',
                        }}
                      >
                        {statusLabel}
                      </span>
                    </div>
                    <div className="reminder-details">
                      <span className="reminder-category">{budget.category_type}</span>
                      {budget.description && (
                        <span
                          className="reminder-description"
                          style={{ fontStyle: 'italic', color: '#6b7280', marginLeft: '8px' }}
                        >
                          {budget.description}
                        </span>
                      )}
                      <span className="reminder-date">
                        Period: {formatDate(budget.start_date)} - {formatDate(budget.end_date)}
                      </span>
                    </div>
                  </div>
                  <div className="reminder-actions">
                    <span className="reminder-amount">
                      {`${CURRENCY}${formatCurrency(spent)} of ${CURRENCY}${formatCurrency(limit)}`}
                    </span>
                    <div className="reminder-buttons">
                      <button
                        className="btn-icon"
                        title="Edit budget"
                        onClick={() => setEditingBudget(budget)}
                      >
                        ✏️
                      </button>
                      <button
                        className="btn-icon danger"
                        title="Delete budget"
                        onClick={async () => {
                          const confirmed = window.confirm('Are you sure you want to delete this budget?');
                          if (!confirmed) return;
                          try {
                            await axios.delete(`${API_URL}/budgets/${budget.budget_id}`, {
                              headers: { Authorization: `Bearer ${token}` },
                            });
                            fetchBudgets();
                          } catch (err) {
                            console.error('Error deleting budget:', err);
                          }
                        }}
                      >
                        🗑
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {showModal && (
        <AddReminderModal
          onClose={() => setShowModal(false)}
          onSuccess={handleBudgetSaved}
        />
      )}

      {editingBudget && (
        <EditBudgetModal
          budget={editingBudget}
          onClose={() => setEditingBudget(null)}
          onSuccess={() => {
            setEditingBudget(null);
            fetchBudgets();
          }}
        />
      )}
    </div>
  );
};

const MetricCard = ({ title, value, color = 'gray', icon }) => {
  return (
    <div className={`reminder-metric-card metric-card-${color}`}>
      <div className="metric-header">
        <h3 className="metric-title">{title}</h3>
        <span className="metric-icon">{icon}</span>
      </div>
      <div className="metric-value">{value}</div>
    </div>
  );
};

export default Reminders;


