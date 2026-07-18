import React, { useState, useEffect } from 'react';
import axios from 'axios';
import { useNavigate } from 'react-router-dom';
import { Search, User, Settings, AlertTriangle, X } from 'lucide-react';
import { useSession } from '../contexts/SessionContext';

const BACKEND_URL = process.env.REACT_APP_BACKEND_URL;
const API = `${BACKEND_URL}/api`;

const EmployeeSelect = () => {
  const [employees, setEmployees] = useState([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [blacklistedEmployee, setBlacklistedEmployee] = useState(null);
  const [warningData, setWarningData] = useState(null);
  const [pendingEmployee, setPendingEmployee] = useState(null);
  const { selectEmployee } = useSession();
  const navigate = useNavigate();

  useEffect(() => {
    loadEmployees();
  }, []);

  const loadEmployees = async () => {
    try {
      const response = await axios.get(`${API}/employees?active_only=true`);
      setEmployees(response.data);
    } catch (error) {
      console.error('Failed to load employees:', error);
    } finally {
      setLoading(false);
    }
  };

  const handleEmployeeSelect = async (employee) => {
    if (employee.blacklisted) {
      setBlacklistedEmployee(employee);
      return;
    }

    // Check for warning status
    try {
      const response = await axios.get(`${API}/employees/${employee.id}/warning-status`);
      if (response.data.show_warning) {
        setWarningData(response.data);
        setPendingEmployee(employee);
        return;
      }
    } catch (error) {
      console.error('Failed to check warning status');
    }

    selectEmployee(employee);
    navigate('/ordering');
  };

  const proceedWithWarning = () => {
    if (pendingEmployee) {
      selectEmployee(pendingEmployee);
      navigate('/ordering');
    }
  };

  const filteredEmployees = employees.filter(emp =>
    emp.display_name.toLowerCase().includes(searchQuery.toLowerCase()) ||
    emp.first_name.toLowerCase().includes(searchQuery.toLowerCase()) ||
    emp.last_name.toLowerCase().includes(searchQuery.toLowerCase())
  );

  return (
    <div className="min-h-screen bg-slate-50 p-8">
      <div className="max-w-7xl mx-auto">
        {/* Header */}
        <div className="flex items-center justify-between mb-8">
          <div>
            <h1 className="text-5xl font-bold text-slate-900 mb-2" style={{fontFamily: 'Outfit'}}>
              Joe Room Manager
            </h1>
            <p className="text-xl text-slate-600" style={{fontFamily: 'DM Sans'}}>
              Select your name to start ordering
            </p>
          </div>
          <button
            data-testid="committee-login-btn"
            onClick={() => navigate('/committee-login')}
            className="h-16 px-8 bg-slate-700 hover:bg-slate-800 text-white text-lg font-semibold rounded-2xl shadow-lg active:scale-95 transition-all flex items-center gap-3"
          >
            <Settings className="w-6 h-6" />
            Committee Login
          </button>
        </div>

        {/* Search Bar */}
        <div className="mb-8">
          <div className="relative">
            <Search className="absolute left-6 top-1/2 -translate-y-1/2 w-8 h-8 text-slate-400" strokeWidth={2.5} />
            <input
              data-testid="employee-search-input"
              type="text"
              placeholder="Search for your name..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full h-20 pl-20 pr-8 text-2xl border-2 border-slate-300 rounded-2xl focus:outline-none focus:border-emerald-500"
            />
          </div>
        </div>

        {/* Employee Grid */}
        {loading ? (
          <div className="text-center py-20 text-xl text-slate-500">Loading employees...</div>
        ) : filteredEmployees.length === 0 ? (
          <div className="text-center py-20 text-xl text-slate-500">No employees found</div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
            {filteredEmployees.map((employee) => (
              <button
                key={employee.id}
                data-testid={`employee-card-${employee.id}`}
                onClick={() => handleEmployeeSelect(employee)}
                className={`h-24 px-6 flex items-center justify-between bg-white border-2 rounded-2xl shadow-sm transition-all active:scale-98 ${
                  employee.blacklisted
                    ? 'border-red-300 bg-red-50 opacity-60'
                    : 'border-slate-200 hover:border-emerald-500 hover:shadow-md'
                }`}
              >
                <div className="flex items-center gap-4">
                  <div className="w-14 h-14 rounded-full bg-emerald-100 flex items-center justify-center overflow-hidden">
                    {employee.photo ? (
                      <img src={employee.photo} alt={employee.display_name} className="w-full h-full object-cover" />
                    ) : (
                      <User className="w-7 h-7 text-emerald-700" strokeWidth={2.5} />
                    )}
                  </div>
                  <div className="text-left">
                    <div className="text-xl font-semibold text-slate-900">{employee.display_name}</div>
                    {employee.blacklisted && (
                      <div className="text-sm text-red-600 font-medium">Account Locked</div>
                    )}
                  </div>
                </div>
                <div className="text-lg font-bold text-slate-600">
                  ${employee.balance.toFixed(2)}
                </div>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Blacklisted Modal */}
      {blacklistedEmployee && (
        <div className="fixed inset-0 bg-black/60 flex items-center justify-center p-8 z-50">
          <div className="bg-white rounded-3xl shadow-2xl max-w-xl w-full p-8">
            <div className="flex items-center justify-center mb-6">
              <div className="w-20 h-20 rounded-full bg-red-100 flex items-center justify-center">
                <AlertTriangle className="w-12 h-12 text-red-600" />
              </div>
            </div>
            <h2 className="text-3xl font-bold text-slate-900 text-center mb-4" style={{fontFamily: 'Outfit'}}>
              Account Suspended
            </h2>
            <p className="text-lg text-slate-700 text-center mb-6">
              Your Joe Room account has been suspended because your outstanding balance exceeds the threshold.
              Please contact the committee after payment has been received.
            </p>
            <button
              data-testid="close-blacklist-modal-btn"
              onClick={() => setBlacklistedEmployee(null)}
              className="w-full h-14 bg-slate-700 hover:bg-slate-800 text-white font-semibold rounded-xl active:scale-95"
            >
              OK
            </button>
          </div>
        </div>
      )}

      {/* Warning Modal */}
      {warningData && pendingEmployee && (
        <div className="fixed inset-0 bg-black/60 flex items-center justify-center p-8 z-50">
          <div className="bg-white rounded-3xl shadow-2xl max-w-xl w-full p-8">
            <div className="flex items-center justify-center mb-6">
              <div className="w-20 h-20 rounded-full bg-amber-100 flex items-center justify-center">
                <AlertTriangle className="w-12 h-12 text-amber-600" />
              </div>
            </div>
            <h2 className="text-3xl font-bold text-slate-900 text-center mb-4" style={{fontFamily: 'Outfit'}}>
              Balance Warning
            </h2>
            <p className="text-lg text-slate-700 text-center mb-4">
              Hi <strong>{pendingEmployee.first_name}</strong>, your outstanding balance is
              <strong className="text-amber-700"> ${warningData.balance.toFixed(2)}</strong>.
            </p>
            <p className="text-lg text-slate-700 text-center mb-6">
              It has been over ${warningData.threshold.toFixed(0)} for {warningData.days_over_threshold} days.
              Please arrange payment to avoid account suspension.
            </p>
            <div className="flex gap-4">
              <button
                data-testid="cancel-warning-btn"
                onClick={() => { setWarningData(null); setPendingEmployee(null); }}
                className="flex-1 h-14 border-2 border-slate-300 text-slate-700 font-semibold rounded-xl active:scale-95"
              >
                Cancel
              </button>
              <button
                data-testid="acknowledge-warning-btn"
                onClick={proceedWithWarning}
                className="flex-1 h-14 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold rounded-xl active:scale-95"
              >
                Continue Ordering
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default EmployeeSelect;
