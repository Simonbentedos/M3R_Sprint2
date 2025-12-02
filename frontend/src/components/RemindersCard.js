import React from 'react';
import './RemindersCard.css';
import { formatCurrency, CURRENCY } from '../utils/format';

const RemindersCard = ({ reminders }) => {
  const activeReminders = reminders || [];

  const formatDate = (dateString) => {
    if (!dateString) return 'Invalid Date';
    try {
      const date = new Date(dateString);
      if (isNaN(date.getTime())) return 'Invalid Date';
      return date.toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
        year: 'numeric'
      });
    } catch (e) {
      return 'Invalid Date';
    }
  };

  return (
    <div className="reminders-card">
      <div className="reminders-header">
        <h3 className="card-title">
          Upcoming Items
        </h3>
      </div>
      <div className="reminders-content">
        {activeReminders.length > 0 ? (
          <div className="reminders-list">
            {activeReminders.slice(0, 5).map((reminder) => {
              // Use amount_limit (budget limit) from the backend
              const amount = Number(reminder.amount_limit ?? 0);

              return (
                <div key={reminder.id || reminder.budget_id} className="reminder-item">
                  <div className="reminder-info">
                    <span className="reminder-title">{reminder.title || reminder.category_name || 'Budget'}</span>
                    <span className="reminder-date">
                      Due: {formatDate(reminder.due_date || reminder.end_date)}
                    </span>
                  </div>
                  <span className="reminder-amount">
                    {`${CURRENCY}${formatCurrency(amount)}`}
                  </span>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="empty-state">
            <p className="empty-message">No upcoming budgets</p>
          </div>
        )}
      </div>
    </div>
  );
};

export default RemindersCard;


