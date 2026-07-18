import React, { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { CheckCircle } from 'lucide-react';
import { useSession } from '../contexts/SessionContext';

const OrderConfirmation = () => {
  const { currentEmployee, resetSession } = useSession();
  const navigate = useNavigate();

  useEffect(() => {
    const timer = setTimeout(() => {
      resetSession();
      navigate('/employee-select');
    }, 3000);

    return () => clearTimeout(timer);
  }, [resetSession, navigate]);

  const firstName = currentEmployee?.first_name || 'Guest';

  return (
    <div className="min-h-screen bg-white flex items-center justify-center p-8">
      <div className="text-center max-w-2xl">
        <div className="flex items-center justify-center mb-8 animate-bounce">
          <CheckCircle className="w-32 h-32 text-emerald-600" strokeWidth={2} />
        </div>
        <h1 className="text-6xl font-bold text-slate-900 mb-6" style={{fontFamily: 'Outfit'}}>
          Thank you, {firstName}!
        </h1>
        <p className="text-3xl text-slate-600" style={{fontFamily: 'DM Sans'}}>
          Your order has been successfully recorded.
        </p>
      </div>
    </div>
  );
};

export default OrderConfirmation;
