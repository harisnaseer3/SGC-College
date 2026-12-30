import React, { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import axios from 'axios';
import { useNotifications } from '../../contexts/NotificationContext';
import Button from '../UI/Button';
import Card from '../UI/Card';

const parseLocalDate = (dateStr) => {
    if (!dateStr) return null;
    const str = String(dateStr).trim().split(' ')[0];
    const parts = str.split('-');
    if (parts.length === 3) {
        const year = parseInt(parts[0], 10);
        const month = parseInt(parts[1], 10) - 1;
        const day = parseInt(parts[2], 10);
        if (!isNaN(year) && !isNaN(month) && !isNaN(day)) {
            return new Date(year, month, day);
        }
    }
    const d = new Date(dateStr);
    return isNaN(d.getTime()) ? null : d;
};

const getSemesterNumber = (admissionDateStr, dueDateStr, feeSemesterNumber, structureType = 'semester') => {
    if (feeSemesterNumber) return feeSemesterNumber;
    if (!admissionDateStr) return 1;
    const admission = parseLocalDate(admissionDateStr);
    const due = dueDateStr ? parseLocalDate(dueDateStr) : new Date();
    
    if (!admission || !due) return 1;
    if (due < admission) return 1;
    const months = (due.getFullYear() - admission.getFullYear()) * 12 + (due.getMonth() - admission.getMonth());
    
    if (structureType === 'weekly') {
        const diffDays = Math.floor((due.getTime() - admission.getTime()) / (1000 * 60 * 60 * 24));
        return Math.max(1, Math.floor(diffDays / 7) + 1);
    }
    if (structureType === 'monthly') {
        return Math.max(1, months + 1);
    }
    if (structureType === 'annual') {
        return Math.max(1, Math.floor(months / 12) + 1);
    }
    return Math.max(1, Math.floor(months / 6) + 1);
};

const getBatchStartYear = (batchName) => {
    if (!batchName) return null;
    const match = String(batchName).match(/\b(19\d\d|20\d\d)\b/);
    return match ? parseInt(match[1], 10) : null;
};

const getSemesterLabel = (student, semNum, dueDateStr) => {
    const sType = student?.program?.structure_type || 'semester';
    const admissionDateStr = student?.admission_date;
    const baseDate = parseLocalDate(admissionDateStr) || parseLocalDate(dueDateStr);
    
    if (sType === 'weekly') {
        if (baseDate) {
            const startD = new Date(baseDate.getTime() + (semNum - 1) * 7 * 24 * 60 * 60 * 1000);
            const endD = new Date(startD.getTime() + 6 * 24 * 60 * 60 * 1000);
            const sStr = startD.toLocaleDateString('default', { day: 'numeric', month: 'short' });
            const eStr = endD.toLocaleDateString('default', { day: 'numeric', month: 'short', year: 'numeric' });
            return `Week ${semNum} (${sStr} - ${eStr})`;
        }
        return `Week ${semNum}`;
    }

    if (sType === 'monthly') {
        if (baseDate) {
            const date = new Date(baseDate.getFullYear(), baseDate.getMonth() + (semNum - 1), 1);
            const monthName = date.toLocaleString('default', { month: 'short' });
            return `Month ${semNum} (${monthName} ${date.getFullYear()})`;
        }
        return `Month ${semNum}`;
    }

    if (sType === 'annual') {
        const batchStartYear = (student?.program?.requires_batch !== false) 
            ? getBatchStartYear(student?.academic_batch?.name) 
            : null;
        const startYearBase = batchStartYear || (baseDate ? baseDate.getFullYear() : null);
        if (startYearBase) {
            const startYear = startYearBase + (semNum - 1);
            return `Year ${semNum} (${startYear}-${startYear + 1})`;
        }
        return `Year ${semNum}`;
    }

    // Default: Semester-wise
    if (!baseDate && !student?.academic_batch?.name) return `Semester ${semNum}`;

    const batchStartYear = (student?.program?.requires_batch !== false) 
        ? getBatchStartYear(student?.academic_batch?.name) 
        : null;

    // Use batch start year if assigned (e.g. Batch 2027-2031 => 2027), otherwise admission year
    const startYear = batchStartYear || (baseDate ? baseDate.getFullYear() : new Date().getFullYear());
    
    // Check student's intake_session first (e.g. 'Spring' or 'Fall'), then batch name, then admission date
    const intakeSession = (student?.intake_session || '').toLowerCase();
    const batchNameLower = (student?.academic_batch?.name || '').toLowerCase();
    let startMonth = 6; // Default to Fall (July)

    if (intakeSession === 'spring') {
        startMonth = 0;
    } else if (intakeSession === 'fall') {
        startMonth = 6;
    } else if (batchNameLower.includes('spring')) {
        startMonth = 0;
    } else if (batchNameLower.includes('fall')) {
        startMonth = 6;
    } else if (baseDate) {
        startMonth = baseDate.getMonth() >= 6 ? 6 : 0;
    }

    const semStartDate = new Date(startYear, startMonth, 1);
    semStartDate.setMonth(semStartDate.getMonth() + (semNum - 1) * 6);
    const term = semStartDate.getMonth() >= 6 ? 'Fall' : 'Spring';
    return `${term} ${semStartDate.getFullYear()}`;
};

const isSplittableFee = (fee) => {
    if (!fee || fee.status === 'paid' || fee.status === 'carried_forward') return false;
    if (fee.remarks?.toLowerCase().includes('(installment')) return false;

    const headName = (fee.fee_head?.name || fee.remarks || '').toLowerCase();
    const freq = (fee.fee_head?.frequency || '').toLowerCase();
    const type = (fee.fee_head?.type || '').toLowerCase();

    const oneTimeKeywords = ['admission', 'registration', 'prospectus', 'security', 'caution', 'id card', 'card fee', 'certificate', 'degree'];
    if (oneTimeKeywords.some(kw => headName.includes(kw))) {
        return false;
    }

    if (freq === 'monthly' || freq === 'per_semester' || freq === 'annual' || freq === 'annually' || type === 'recurring') {
        return true;
    }

    if (headName.includes('monthly') || headName.includes('tuition') || headName.includes('tution') || headName.includes('semester') || headName.includes('annual') || headName.includes('program') || headName.includes('course')) {
        return true;
    }

    return false;
};

const getInstallmentDueDate = (baseDueDateStr, installmentIndex = 0, isAnnual = false) => {
    let baseDate = parseLocalDate(baseDueDateStr);
    if (!baseDate || baseDate.getFullYear() < 2020) {
        baseDate = new Date();
        baseDate.setDate(baseDate.getDate() + 15);
    }
    const d = new Date(baseDate);
    if (isAnnual) {
        d.setMonth(d.getMonth() + installmentIndex);
    } else {
        d.setDate(d.getDate() + (installmentIndex * 15));
    }
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
};

const calculateEqualInstallments = (totalAmount, count, baseDate, isAnnual = false) => {
    const total = parseFloat(totalAmount) || 0;
    const equalAmount = Math.floor((total / count) * 100) / 100;
    const remainder = parseFloat((total - (equalAmount * count)).toFixed(2));

    return Array(count).fill(0).map((_, i) => ({
        amount: (i === count - 1 ? (equalAmount + remainder).toFixed(2) : equalAmount.toFixed(2)),
        due_date: getInstallmentDueDate(baseDate, i, isAnnual)
    }));
};

const StudentLedgerDetail = () => {
    const { studentId } = useParams();
    const navigate = useNavigate();
    const [ledger, setLedger] = useState(null);
    const [loading, setLoading] = useState(true);
    const [editingFee, setEditingFee] = useState(null);
    const [adjustment, setAdjustment] = useState({ discount_amount: 0, fine_amount: 0, discount_type: 'fixed', apply_to_all: false, apply_due_date_to_all: false });
    const [splittingFee, setSplittingFee] = useState(null);
    const [installments, setInstallments] = useState([]);
    const [selectedPeriods, setSelectedPeriods] = useState([]);
    const [voucherModal, setVoucherModal] = useState(null); // { semNum, fees }
    const [voucherModalSelected, setVoucherModalSelected] = useState([]);
    const [voucherDates, setVoucherDates] = useState({ generated_date: '', due_date: '' });
    const [editingVoucher, setEditingVoucher] = useState(null); // { id, voucher_number, generated_date, due_date }
    const { showSuccess, showError } = useNotifications();

    const getDefaultVoucherDates = (genDateStr) => {
        const now = genDateStr ? new Date(`${genDateStr}T00:00:00`) : new Date();
        const y = now.getFullYear();
        const m = String(now.getMonth() + 1).padStart(2, '0');
        const genDay = String(now.getDate()).padStart(2, '0');
        const generated_date = `${y}-${m}-${genDay}`;
        const dueDay = String(now.getDate() <= 20 ? 20 : now.getDate()).padStart(2, '0');
        const due_date = `${y}-${m}-${dueDay}`;
        return { generated_date, due_date };
    };

    useEffect(() => {
        fetchLedger();
    }, [studentId]);

    const fetchLedger = async () => {
        setLoading(true);
        try {
            const response = await axios.get(`/api/student-fees/ledger/${studentId}`);
            setLedger(response.data.data);
        } catch (error) {
            showError('Failed to fetch student ledger');
            navigate('/fees/ledgers');
        } finally {
            setLoading(false);
        }
    };

    const handleGenerateVoucher = async (feeIds) => {
        try {
            const payload = {
                student_id: studentId,
                fee_ids: feeIds,
                generated_date: voucherDates.generated_date || undefined,
                due_date: voucherDates.due_date || undefined
            };
            await axios.post('/api/student-fees/vouchers/generate', payload);
            showSuccess('Voucher generated successfully!');
            fetchLedger();
        } catch (error) {
            showError(error.response?.data?.message || 'Failed to generate voucher');
        }
    };

    const openVoucherModal = (semNum, fees) => {
        const eligible = fees.filter(f => f.status !== 'paid' && f.status !== 'carried_forward' && !f.voucher_number);
        setVoucherModal({ semNum, fees: eligible });
        setVoucherModalSelected(eligible.map(f => f.id));
        setVoucherDates(getDefaultVoucherDates());
    };

    const handleUpdateVoucherDates = async (e) => {
        e.preventDefault();
        if (!editingVoucher) return;
        try {
            await axios.put(`/api/student-fees/vouchers/${editingVoucher.id}`, {
                generated_date: editingVoucher.generated_date,
                due_date: editingVoucher.due_date
            });
            showSuccess('Voucher dates updated successfully');
            setEditingVoucher(null);
            fetchLedger();
        } catch (error) {
            showError(error.response?.data?.message || 'Failed to update voucher dates');
        }
    };

    const handleUpdateFee = async (e) => {
        e.preventDefault();
        try {
            await axios.put(`/api/student-fees/${editingFee.id}`, adjustment);
            showSuccess('Fee record updated successfully');
            setEditingFee(null);
            fetchLedger();
        } catch (error) {
            showError(error.response?.data?.message || 'Failed to update fee record');
        }
    };

    const handleSplitFee = async (e) => {
        e.preventDefault();
        const total = installments.reduce((sum, inst) => sum + parseFloat(inst.amount || 0), 0);
        if (Math.abs(total - splittingFee.balance_amount) > 0.01) {
            showError(`Total installments (Rs. ${total}) must equal the current balance (Rs. ${splittingFee.balance_amount})`);
            return;
        }

        try {
            await axios.post(`/api/student-fees/split/${splittingFee.id}`, { installments });
            showSuccess('Fee successfully split into installments');
            setSplittingFee(null);
            fetchLedger();
        } catch (error) {
            showError(error.response?.data?.message || 'Failed to split fee');
        }
    };

    const handleRevertSplit = async (fee) => {
        if (!window.confirm('Are you sure you want to delete these installments and merge them back into a single fee record?')) {
            return;
        }

        try {
            await axios.post(`/api/student-fees/revert-split/${fee.id}`);
            showSuccess('Installments successfully merged back into a single fee');
            fetchLedger();
        } catch (error) {
            showError(error.response?.data?.message || 'Failed to revert installments');
        }
    };

    if (loading) return <div className="py-20 text-center animate-pulse text-slate-500 font-bold uppercase tracking-widest text-xs">Loading Ledger...</div>;
    if (!ledger) return null;

    const isAnnualProgram = (ledger?.student?.program?.structure_type || '').toLowerCase() === 'annual' 
        || (ledger?.student?.program?.name || '').toLowerCase().includes('annual')
        || (ledger?.student?.program?.name || '').toLowerCase().includes('f.s.c')
        || (ledger?.student?.program?.name || '').toLowerCase().includes('fsc')
        || (ledger?.student?.program?.name || '').toLowerCase().includes('fa')
        || (ledger?.student?.program?.name || '').toLowerCase().includes('ics')
        || (ledger?.student?.program?.name || '').toLowerCase().includes('i.com')
        || (ledger?.student?.program?.name || '').toLowerCase().includes('matric');

    const maxInstallments = isAnnualProgram ? 12 : 4;

    return (
        <div className="p-8 space-y-6">
            <div className="flex justify-between items-center">
                <div className="flex items-center gap-4">
                    <button onClick={() => navigate('/fees/ledgers')} className="p-2 hover:bg-slate-100 rounded-full transition-colors">
                        <svg className="w-6 h-6 text-slate-600" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M10 19l-7-7m0 0l7-7m-7 7h18" /></svg>
                    </button>
                    <div>
                        <h1 className="text-2xl font-bold text-slate-900">Student Fee Ledger</h1>
                        <p className="text-slate-500 text-sm">Detailed financial history for {ledger.student?.first_name} {ledger.student?.last_name} (ID: {studentId})</p>
                    </div>
                </div>
                {ledger.fees.some(f => f.status !== 'paid' && !f.voucher_number) && (
                    <Button 
                        onClick={() => {
                            const structureType = ledger.student?.program?.structure_type || 'semester';
                            const ungeneratedFees = ledger.fees.filter(f => f.status !== 'paid' && f.status !== 'carried_forward' && !f.voucher_number).sort((a, b) => new Date(a.due_date) - new Date(b.due_date));
                            if (ungeneratedFees.length > 0) {
                                const earliest = ungeneratedFees[0];
                                const semNum = getSemesterNumber(ledger.student.admission_date, earliest.due_date, earliest.semester_number, structureType);
                                const semFees = ungeneratedFees.filter(f => getSemesterNumber(ledger.student.admission_date, f.due_date, f.semester_number, structureType) === semNum);
                                openVoucherModal(semNum, semFees);
                            }
                        }} 
                        variant="primary"
                        className="bg-indigo-600 hover:bg-indigo-700 text-white font-bold"
                    >
                        Generate Current Voucher
                    </Button>
                )}
                {selectedPeriods.length > 0 && (
                    <Button 
                        onClick={async () => {
                            try {
                                const structureType = ledger.student?.program?.structure_type || 'semester';
                                const selectedSems = Object.values(ledger.fees.reduce((acc, fee) => {
                                    const semNum = getSemesterNumber(ledger.student?.admission_date, fee.due_date, fee.semester_number, structureType);
                                    const key = `Period-${semNum}`;
                                    if (selectedPeriods.includes(key)) {
                                        acc.add(semNum);
                                    }
                                    return acc;
                                }, new Set()));
                                
                                for (const sem of selectedSems) {
                                    await axios.post('/api/student-fees/vouchers/generate', {
                                        student_id: studentId,
                                        semester_number: sem
                                    });
                                }
                                showSuccess('Selected voucher(s) generated successfully!');
                                setSelectedPeriods([]);
                                fetchLedger();
                            } catch (error) {
                                showError(error.response?.data?.message || 'Failed to generate selected vouchers');
                            }
                        }} 
                        variant="primary"
                        className="animate-bounce bg-indigo-600 hover:bg-indigo-700 text-white font-bold"
                    >
                        Generate Selected ({selectedPeriods.length})
                    </Button>
                )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-6 gap-6">
                <Card className="p-6 bg-violet-50 border-violet-100">
                    <div className="text-xs font-bold text-violet-500 uppercase">
                        {ledger?.student?.program?.structure_type === 'weekly' ? 'Total Weeks' : (ledger?.student?.program?.structure_type === 'monthly' ? 'Total Months' : (ledger?.student?.program?.structure_type === 'annual' ? 'Total Years' : 'Total Semesters'))}
                    </div>
                    <div className="text-2xl font-bold text-violet-700">
                        {ledger ? new Set([...(ledger.fees || []), ...(ledger.paid_fees || [])].map(fee => getSemesterNumber(ledger.student?.admission_date, fee.due_date, fee.semester_number, ledger?.student?.program?.structure_type || 'semester'))).size : 0}
                    </div>
                </Card>
                <Card className="p-6 bg-fuchsia-50 border-fuchsia-100">
                    <div className="text-xs font-bold text-fuchsia-500 uppercase">Total Vouchers</div>
                    <div className="text-2xl font-bold text-fuchsia-700">
                        {ledger ? new Set([...(ledger.fees || []), ...(ledger.paid_fees || [])].map(fee => fee.voucher_number).filter(Boolean)).size : 0}
                    </div>
                </Card>
                <Card className="p-6 bg-slate-50 border-slate-100">
                    <div className="text-xs font-bold text-slate-500 uppercase">Total Payable</div>
                    <div className="text-2xl font-bold text-slate-900">Rs. {Number(ledger.summary?.total_payable || 0).toLocaleString()}</div>
                </Card>
                <Card className="p-6 bg-amber-50 border-amber-100">
                    <div className="text-xs font-bold text-amber-500 uppercase">Total Discounts</div>
                    <div className="text-2xl font-bold text-amber-700">Rs. {Number(ledger.summary?.total_discounts || 0).toLocaleString()}</div>
                </Card>
                <Card className="p-6 bg-fuchsia-50 border-fuchsia-100">
                    <div className="text-xs font-bold text-fuchsia-500 uppercase">Total Paid</div>
                    <div className="text-2xl font-bold text-fuchsia-700">Rs. {Number(ledger.summary?.total_paid || 0).toLocaleString()}</div>
                </Card>
                <Card className="p-6 bg-rose-50 border-rose-100">
                    <div className="text-xs font-bold text-rose-500 uppercase">Net Balance</div>
                    <div className="text-2xl font-bold text-rose-700">Rs. {Number(ledger.summary?.total_balance || 0).toLocaleString()}</div>
                </Card>
            </div>

            <div className="space-y-6">
                <div className="flex items-center justify-between">
                    <h2 className="text-lg font-black text-slate-800 uppercase tracking-widest">Fee Billing Details</h2>
                </div>
                {Object.values([...(ledger.fees || []), ...(ledger.paid_fees || [])].reduce((acc, fee) => {
                    const structureType = ledger.student?.program?.structure_type || 'semester';
                    const semNum = getSemesterNumber(ledger.student?.admission_date, fee.due_date, fee.semester_number, structureType);
                    const key = `Period-${semNum}`;
                    if (!acc[key]) {
                        acc[key] = {
                            label: getSemesterLabel(ledger.student, semNum, fee.due_date),
                            key: key,
                            semNum: semNum,
                            fees: []
                        };
                    }
                    acc[key].fees.push(fee);
                    return acc;
                }, {})).sort((a, b) => a.semNum - b.semNum).map((group) => (
                    <Card key={group.key} className={`overflow-hidden border-slate-200 shadow-sm transition-all duration-300 ${selectedPeriods.includes(group.key) ? 'ring-2 ring-indigo-500 bg-indigo-50/10' : ''}`}>
                        <div className="bg-slate-50 px-6 py-3 border-b border-slate-200 flex justify-between items-center">
                            <div className="flex items-center gap-3">
                                {!group.fees.some(f => f.voucher_number) && group.fees.some(f => f.status !== 'paid') && (
                                    <input 
                                        type="checkbox"
                                        className="w-4 h-4 text-indigo-600 rounded border-slate-300 focus:ring-indigo-500"
                                        checked={selectedPeriods.includes(group.key)}
                                        onChange={() => {
                                            if (selectedPeriods.includes(group.key)) {
                                                setSelectedPeriods(selectedPeriods.filter(p => p !== group.key));
                                            } else {
                                                setSelectedPeriods([...selectedPeriods, group.key]);
                                            }
                                        }}
                                    />
                                )}
                                <h3 className="text-sm font-bold text-slate-700 uppercase tracking-wider">{group.label}</h3>
                            </div>
                            {group.fees.some(f => f.voucher_number) ? (() => {
                                const vNum = group.fees.find(f => f.voucher_number)?.voucher_number;
                                const vObj = ledger.vouchers?.[vNum];
                                return (
                                    <div className="flex items-center gap-2">
                                        <span className="text-[10px] font-bold text-slate-500">Voucher: #{vNum}</span>
                                        {vObj && vObj.status === 'unpaid' && (
                                            <Button 
                                                onClick={() => {
                                                    const genStr = vObj.created_at ? vObj.created_at.split('T')[0] : '';
                                                    const dueStr = vObj.due_date ? vObj.due_date.split('T')[0] : '';
                                                    setEditingVoucher({
                                                        id: vObj.id,
                                                        voucher_number: vNum,
                                                        generated_date: genStr,
                                                        due_date: dueStr
                                                    });
                                                }} 
                                                variant="secondary" 
                                                size="sm"
                                                className="text-[10px] py-1 px-3"
                                            >
                                                Edit Dates
                                            </Button>
                                        )}
                                        <Button 
                                            onClick={() => window.open(`/fees/voucher/${studentId}?voucher_number=${vNum}`, '_blank')} 
                                            variant="secondary" 
                                            size="sm"
                                            className="text-[10px] py-1 px-3"
                                        >
                                            Print Voucher
                                        </Button>
                                    </div>
                                );
                            })() : (
                                <Button 
                                    onClick={() => openVoucherModal(group.semNum, group.fees)} 
                                    variant="primary" 
                                    size="sm"
                                    className="text-[10px] py-1 px-3 bg-indigo-600 hover:bg-indigo-700 text-white font-bold"
                                >
                                    Generate Voucher
                                </Button>
                            )}
                        </div>
                        <table className="w-full text-left">
                            <thead className="bg-white border-b border-slate-100">
                                <tr>
                                    <th className="px-6 py-3 text-[10px] font-bold text-slate-400 uppercase">Fee Head</th>
                                    <th className="px-6 py-3 text-[10px] font-bold text-slate-400 uppercase text-right">Amount</th>
                                    <th className="px-6 py-3 text-[10px] font-bold text-slate-400 uppercase text-right">Fine</th>
                                    <th className="px-6 py-3 text-[10px] font-bold text-slate-400 uppercase text-right">Discount</th>
                                    <th className="px-6 py-3 text-[10px] font-bold text-slate-400 uppercase text-right">Paid</th>
                                    <th className="px-6 py-3 text-[10px] font-bold text-slate-400 uppercase text-right">Balance</th>
                                    <th className="px-6 py-3 text-[10px] font-bold text-slate-400 uppercase text-center">Status</th>
                                    <th className="px-6 py-3 text-[10px] font-bold text-slate-400 uppercase text-center">Actions</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-50">
                                {group.fees.map((fee) => (
                                    <tr key={fee.id} className="hover:bg-slate-50/50 transition-colors">
                                        <td className="px-6 py-4 text-sm font-semibold text-slate-800">
                                            {fee.fee_head?.name || fee.remarks || 'Unknown Fee'}
                                            {fee.fee_head?.name && fee.remarks && <div className="text-[10px] text-slate-400 font-normal">{fee.remarks}</div>}
                                        </td>
                                        <td className="px-6 py-4 text-sm font-bold text-slate-900 text-right">Rs. {Number(fee.amount).toLocaleString()}</td>
                                        <td className="px-6 py-4 text-sm font-bold text-rose-600 text-right">Rs. {Number(fee.fine_amount || 0).toLocaleString()}</td>
                                        <td className="px-6 py-4 text-sm font-bold text-amber-600 text-right">Rs. {Number(fee.discount_amount || 0).toLocaleString()}</td>
                                        <td className="px-6 py-4 text-sm font-bold text-fuchsia-600 text-right">Rs. {Number(fee.paid_amount || 0).toLocaleString()}</td>
                                        <td className="px-6 py-4 text-sm font-bold text-rose-600 text-right">Rs. {Number(fee.balance_amount).toLocaleString()}</td>
                                        <td className="px-6 py-4 text-center">
                                            <span className={`px-2 py-1 rounded-full text-[10px] font-bold uppercase ${
                                                fee.status === 'unpaid' ? 'bg-rose-100 text-rose-800 border border-rose-200' :
                                                fee.status === 'partial' ? 'bg-amber-100 text-amber-800 border border-amber-200' :
                                                fee.status === 'carried_forward' ? 'bg-slate-100 text-slate-700 border border-slate-200' :
                                                'bg-fuchsia-100 text-fuchsia-800 border border-fuchsia-200'
                                            }`}>
                                                {fee.status === 'carried_forward' ? 'carried fwd' : fee.status}
                                            </span>
                                        </td>
                                        <td className="px-6 py-4 text-center">
                                            <div className="flex flex-col gap-1">
                                                {fee.status !== 'paid' && fee.status !== 'carried_forward' && !fee.voucher_number && fee.remarks?.toLowerCase().includes('(installment') && (
                                                    <button 
                                                        onClick={() => openVoucherModal(fee.semester_number, [fee])}
                                                        className="text-[10px] font-bold text-indigo-600 hover:text-indigo-800 underline decoration-indigo-200 underline-offset-4"
                                                    >
                                                        Generate Voucher
                                                    </button>
                                                )}
                                                {fee.voucher_number && (
                                                    <div className="flex flex-col items-center gap-0.5">
                                                        <span className="text-[10px] font-bold text-slate-500">Voucher: #{fee.voucher_number}</span>
                                                        <button 
                                                            onClick={() => window.open(`/fees/voucher/${studentId}?voucher_number=${fee.voucher_number}`, '_blank')}
                                                            className="text-[10px] font-bold text-indigo-600 hover:text-indigo-800 underline decoration-indigo-200 underline-offset-4"
                                                        >
                                                            Print
                                                        </button>
                                                    </div>
                                                )}
                                                <button 
                                                    disabled={fee.status === 'paid' || fee.status === 'carried_forward'}
                                                    onClick={() => {
                                                        setEditingFee(fee);
                                                        
                                                        const now = new Date();
                                                        const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
                                                        let defaultDueDate = '';
                                                        if (fee.due_date) {
                                                            const parsed = parseLocalDate(fee.due_date);
                                                            if (parsed && parsed.getFullYear() >= 2020) {
                                                                const y = parsed.getFullYear();
                                                                const m = String(parsed.getMonth() + 1).padStart(2, '0');
                                                                const d = String(parsed.getDate()).padStart(2, '0');
                                                                const candidate = `${y}-${m}-${d}`;
                                                                if (candidate >= todayStr) {
                                                                    defaultDueDate = candidate;
                                                                }
                                                            }
                                                        }
                                                        if (!defaultDueDate) {
                                                            const targetDay = now.getDate() <= 20 ? 20 : now.getDate();
                                                            const y = now.getFullYear();
                                                            const m = String(now.getMonth() + 1).padStart(2, '0');
                                                            const d = String(targetDay).padStart(2, '0');
                                                            defaultDueDate = `${y}-${m}-${d}`;
                                                        }

                                                        setAdjustment({ 
                                                            discount_amount: fee.discount_amount || 0, 
                                                            fine_amount: fee.fine_amount || 0, 
                                                            due_date: defaultDueDate,
                                                            discount_type: 'fixed',
                                                            apply_to_all: false,
                                                            apply_due_date_to_all: false 
                                                        });
                                                    }}
                                                    className={`text-[10px] font-bold underline underline-offset-4 ${
                                                        (fee.status === 'paid' || fee.status === 'carried_forward')
                                                        ? 'text-slate-300 cursor-not-allowed decoration-slate-100' 
                                                        : 'text-indigo-600 hover:text-indigo-800 decoration-indigo-200'
                                                    }`}
                                                >
                                                    Adjust
                                                </button>
                                                {isSplittableFee(fee) && (
                                                    <button 
                                                        onClick={() => {
                                                            setSplittingFee(fee);
                                                            setInstallments(calculateEqualInstallments(fee.balance_amount, 2, fee.due_date, isAnnualProgram));
                                                        }}
                                                        className="text-[10px] font-bold text-emerald-600 hover:text-emerald-800 underline decoration-emerald-200 underline-offset-4"
                                                    >
                                                        Split
                                                    </button>
                                                )}
                                                {fee.status !== 'paid' && fee.status !== 'carried_forward' && fee.remarks?.toLowerCase().includes('(installment') && (
                                                    <button 
                                                        onClick={() => handleRevertSplit(fee)}
                                                        className="text-[10px] font-bold text-rose-600 hover:text-rose-800 underline decoration-rose-200 underline-offset-4"
                                                    >
                                                        Delete Installments
                                                    </button>
                                                )}
                                            </div>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </Card>
                ))}
            </div>

            {/* Payment History / Receipts Section */}
            <div className="space-y-6 pt-10">
                <div className="flex items-center justify-between border-b border-slate-200 pb-4">
                    <div className="flex items-center gap-3">
                        <div className="w-8 h-8 bg-emerald-100 rounded-lg flex items-center justify-center">
                            <svg className="w-5 h-5 text-emerald-600" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" /></svg>
                        </div>
                        <h2 className="text-lg font-black text-slate-800 uppercase tracking-widest">Payment History</h2>
                    </div>
                </div>

                {/* Paid monthly voucher groups */}
                {ledger.paid_fees && ledger.paid_fees.length > 0 && (
                    <div className="space-y-4">
                        <div className="text-xs font-bold text-slate-500 uppercase tracking-widest px-1">Cleared Vouchers</div>
                        {Object.values(ledger.paid_fees.reduce((acc, fee) => {
                            const structureType = ledger.student?.program?.structure_type || 'semester';
                            const semNum = getSemesterNumber(ledger.student?.admission_date, fee.due_date, fee.semester_number, structureType);
                            const key = `Period-${semNum}`;
                            if (!acc[key]) {
                                acc[key] = {
                                    label: getSemesterLabel(ledger.student, semNum, fee.due_date),
                                    key: key,
                                    semNum: semNum,
                                    fees: []
                                };
                            }
                            acc[key].fees.push(fee);
                            return acc;
                        }, {})).sort((a, b) => a.semNum - b.semNum).map((group) => {
                            const voucherNums = [...new Set(group.fees.map(f => f.voucher_number).filter(Boolean))];
                            const matchedPayment = (ledger.payments || []).find(p => voucherNums.includes(p.voucher_number));
                            const paidDateRaw = matchedPayment?.payment_date || group.fees[0]?.updated_at;
                            const paidDateStr = paidDateRaw
                                ? new Date(paidDateRaw).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })
                                : null;

                            return (
                            <Card key={group.key} className="overflow-hidden border-emerald-100 shadow-sm opacity-80">
                                <div className="bg-emerald-50 px-6 py-3 border-b border-emerald-100 flex justify-between items-center">
                                    <div className="flex items-center gap-2">
                                        <span className="w-2 h-2 rounded-full bg-emerald-500 inline-block"></span>
                                        <h3 className="text-sm font-bold text-emerald-800 uppercase tracking-wider">{group.label}</h3>
                                        {paidDateStr && (
                                            <span className="text-[11px] font-semibold text-emerald-700 bg-emerald-100/70 px-2 py-0.5 rounded-md">
                                                Paid on: {paidDateStr}
                                            </span>
                                        )}
                                    </div>
                                    <span className="text-[10px] font-bold text-emerald-600 uppercase tracking-widest bg-emerald-100 px-2 py-1 rounded-full">Paid</span>
                                </div>
                                <table className="w-full text-left">
                                    <thead className="bg-white border-b border-slate-100">
                                        <tr>
                                            <th className="px-6 py-3 text-[10px] font-bold text-slate-400 uppercase">Fee Head</th>
                                            <th className="px-6 py-3 text-[10px] font-bold text-slate-400 uppercase text-right">Amount</th>
                                            <th className="px-6 py-3 text-[10px] font-bold text-slate-400 uppercase text-right">Discount</th>
                                            <th className="px-6 py-3 text-[10px] font-bold text-slate-400 uppercase text-right">Paid</th>
                                            <th className="px-6 py-3 text-[10px] font-bold text-slate-400 uppercase text-center">Status</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-50">
                                        {group.fees.map((fee) => (
                                            <tr key={fee.id} className="bg-slate-50/30">
                                                <td className="px-6 py-3 text-sm font-semibold text-slate-600">
                                                    {fee.fee_head?.name}
                                                    {fee.remarks && <div className="text-[10px] text-slate-400 font-normal">{fee.remarks}</div>}
                                                </td>
                                                <td className="px-6 py-3 text-sm font-bold text-slate-500 text-right">Rs. {Number(fee.amount).toLocaleString()}</td>
                                                <td className="px-6 py-3 text-sm font-bold text-amber-500 text-right">Rs. {Number(fee.discount_amount || 0).toLocaleString()}</td>
                                                <td className="px-6 py-3 text-sm font-bold text-emerald-600 text-right">Rs. {Number(fee.paid_amount || 0).toLocaleString()}</td>
                                                <td className="px-6 py-3 text-center">
                                                    <span className="px-2 py-1 rounded-full text-[10px] font-bold uppercase bg-emerald-100 text-emerald-700">Paid</span>
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </Card>
                            );
                        })}
                    </div>
                )}

                {/* Payment receipts */}
                <div className="text-xs font-bold text-slate-500 uppercase tracking-widest px-1 pt-2">Receipts</div>
                <Card className="overflow-hidden border-slate-200 shadow-sm">
                    <table className="w-full text-left">
                        <thead className="bg-slate-50 border-b border-slate-200">
                            <tr>
                                <th className="px-6 py-4 text-[10px] font-bold text-slate-400 uppercase tracking-widest">Receipt #</th>
                                <th className="px-6 py-4 text-[10px] font-bold text-slate-400 uppercase tracking-widest">Date</th>
                                <th className="px-6 py-4 text-[10px] font-bold text-slate-400 uppercase tracking-widest">Method</th>
                                <th className="px-6 py-4 text-[10px] font-bold text-slate-400 uppercase tracking-widest">Reference</th>
                                <th className="px-6 py-4 text-[10px] font-bold text-slate-400 uppercase tracking-widest text-right">Amount</th>
                                <th className="px-6 py-4 text-[10px] font-bold text-slate-400 uppercase tracking-widest text-center">Actions</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                            {ledger.payments && ledger.payments.length > 0 ? (
                                ledger.payments.map((payment) => (
                                    <tr key={payment.id} className="hover:bg-slate-50/50 transition-colors">
                                        <td className="px-6 py-4 font-black text-slate-900 text-sm">{payment.receipt_number}</td>
                                        <td className="px-6 py-4 text-slate-600 text-sm font-medium">
                                            {new Date(payment.payment_date).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })}
                                        </td>
                                        <td className="px-6 py-4">
                                            <span className="px-2 py-1 bg-slate-100 text-slate-600 rounded-md text-[10px] font-bold uppercase">
                                                {payment.payment_method}
                                            </span>
                                        </td>
                                        <td className="px-6 py-4 text-slate-500 text-xs italic">{payment.transaction_id || 'N/A'}</td>
                                        <td className="px-6 py-4 text-emerald-600 font-black text-right">Rs. {Number(payment.amount).toLocaleString()}</td>
                                        <td className="px-6 py-4 text-center">
                                            <button 
                                                onClick={() => window.open(`/fees/receipt/${payment.id}`, '_blank')}
                                                className="text-[10px] font-bold text-indigo-600 hover:text-indigo-800 underline decoration-indigo-200 underline-offset-4"
                                            >
                                                Print
                                            </button>
                                        </td>
                                    </tr>
                                ))
                            ) : (
                                <tr>
                                    <td colSpan="6" className="px-6 py-12 text-center text-slate-400 italic text-sm">
                                        No payment records found for this student.
                                    </td>
                                </tr>
                            )}
                        </tbody>
                    </table>
                </Card>
            </div>

            {/* Adjustment Modal */}
            {editingFee && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-sm p-4">
                    <Card className="w-full max-w-md shadow-2xl animate-in zoom-in-95 duration-200">
                        <div className="p-6 border-b border-slate-100 flex justify-between items-center">
                            <h3 className="font-bold text-slate-800">Adjust Fee: {editingFee.fee_head?.name}</h3>
                            <button onClick={() => setEditingFee(null)} className="text-slate-400 hover:text-slate-600">
                                <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M6 18L18 6M6 6l12 12" /></svg>
                            </button>
                        </div>
                        <form onSubmit={handleUpdateFee} className="p-6 space-y-4">
                            <div>
                                <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Discount</label>
                                <div className="flex gap-2">
                                    <input 
                                        type="number" 
                                        className="flex-1 p-3 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-indigo-500 outline-none"
                                        value={adjustment.discount_amount}
                                        onChange={(e) => setAdjustment({ ...adjustment, discount_amount: e.target.value })}
                                        placeholder="0.00"
                                    />
                                    <select 
                                        className="w-24 p-3 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-indigo-500 outline-none text-xs font-bold"
                                        value={adjustment.discount_type}
                                        onChange={(e) => setAdjustment({ ...adjustment, discount_type: e.target.value })}
                                    >
                                        <option value="fixed">Fixed</option>
                                        <option value="percentage">%</option>
                                    </select>
                                </div>
                            </div>
                            <div>
                                <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Fine Amount</label>
                                <input 
                                    type="number" 
                                    className="w-full p-3 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-indigo-500 outline-none"
                                    value={adjustment.fine_amount}
                                    onChange={(e) => setAdjustment({ ...adjustment, fine_amount: e.target.value })}
                                />
                            </div>
                            <div>
                                <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Due Date</label>
                                <input 
                                    type="date" 
                                    disabled={editingFee.status !== 'unpaid' || (editingFee.voucher_number && ledger.vouchers?.[editingFee.voucher_number]?.status && ledger.vouchers?.[editingFee.voucher_number]?.status !== 'unpaid')}
                                    min={(() => {
                                        if (editingFee.voucher_number && ledger.vouchers?.[editingFee.voucher_number]?.created_at) {
                                            return ledger.vouchers[editingFee.voucher_number].created_at.split('T')[0];
                                        }
                                        const now = new Date();
                                        return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
                                    })()}
                                    className="w-full p-3 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-indigo-500 outline-none disabled:opacity-50 disabled:cursor-not-allowed"
                                    value={adjustment.due_date || ''}
                                    onChange={(e) => setAdjustment({ ...adjustment, due_date: e.target.value })}
                                />
                            </div>
                            <div className="space-y-2">
                                <div className="flex items-center gap-2 p-3 bg-rose-50 rounded-xl border border-rose-100">
                                    <input 
                                        type="checkbox" 
                                        id="apply_to_all"
                                        className="w-4 h-4 text-rose-600 rounded"
                                        checked={adjustment.apply_to_all}
                                        onChange={(e) => setAdjustment({ ...adjustment, apply_to_all: e.target.checked })}
                                    />
                                    <label htmlFor="apply_to_all" className="text-sm font-bold text-rose-700">Apply discount/fine to this fee head in all semesters</label>
                                </div>
                                <div className="flex items-center gap-2 p-3 bg-indigo-50 rounded-xl border border-indigo-100">
                                    <input 
                                        type="checkbox" 
                                        id="apply_due_date_to_all"
                                        className="w-4 h-4 text-indigo-600 rounded"
                                        checked={adjustment.apply_due_date_to_all}
                                        onChange={(e) => setAdjustment({ ...adjustment, apply_due_date_to_all: e.target.checked })}
                                    />
                                    <label htmlFor="apply_due_date_to_all" className="text-sm font-bold text-indigo-700">Apply due date to all unpaid fees</label>
                                </div>
                            </div>
                            <div className="pt-4 flex gap-3">
                                <Button type="button" variant="secondary" className="flex-1" onClick={() => setEditingFee(null)}>Cancel</Button>
                                <Button type="submit" className="flex-1">Apply Changes</Button>
                            </div>
                        </form>
                    </Card>
                </div>
            )}

            {/* Split Modal */}
            {splittingFee && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-sm p-4">
                    <Card className="w-full max-w-2xl shadow-2xl animate-in zoom-in-95 duration-200">
                        <div className="p-6 border-b border-slate-100 flex justify-between items-center bg-slate-50">
                            <div>
                                <h3 className="font-bold text-slate-800 text-lg">Split into Installments</h3>
                                <p className="text-xs text-slate-500 font-medium uppercase tracking-wider">Target Balance: <span className="text-slate-900 font-bold">Rs. {Number(splittingFee.balance_amount).toLocaleString()}</span></p>
                            </div>
                            <button onClick={() => setSplittingFee(null)} className="text-slate-400 hover:text-slate-600">
                                <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M6 18L18 6M6 6l12 12" /></svg>
                            </button>
                        </div>
                        <form onSubmit={handleSplitFee} className="p-6">
                            <div className="flex items-center gap-2 mb-4 bg-slate-50 p-3 rounded-xl border border-slate-100">
                                <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider whitespace-nowrap">Quick Split:</span>
                                <div className="flex flex-wrap gap-1.5">
                                    {(isAnnualProgram ? [2, 3, 4, 6, 8, 10, 12] : [2, 3, 4]).map(count => (
                                        <button
                                            key={count}
                                            type="button"
                                            onClick={() => {
                                                setInstallments(calculateEqualInstallments(splittingFee.balance_amount, count, splittingFee.due_date, isAnnualProgram));
                                            }}
                                            className={`px-2.5 py-1 text-xs font-bold rounded-lg transition-all ${
                                                installments.length === count 
                                                    ? 'bg-indigo-600 text-white shadow-sm' 
                                                    : 'bg-white text-slate-600 hover:bg-slate-200 border border-slate-200'
                                            }`}
                                        >
                                            {count} Inst.
                                        </button>
                                    ))}
                                </div>
                            </div>

                            <div className="space-y-3 max-h-[48vh] overflow-y-auto pr-2 mb-6">
                                {installments.map((inst, idx) => (
                                    <div key={idx} className="flex gap-4 items-end bg-slate-50 p-3 rounded-xl border border-slate-100">
                                        <div className="flex-1">
                                            <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Inst. {idx + 1} Amount</label>
                                            <input 
                                                type="number" 
                                                className="w-full p-2 bg-white border border-slate-200 rounded-lg outline-none focus:ring-2 focus:ring-indigo-500 text-sm"
                                                value={inst.amount}
                                                onChange={(e) => {
                                                    const newInst = [...installments];
                                                    newInst[idx].amount = e.target.value;
                                                    setInstallments(newInst);
                                                }}
                                                required
                                            />
                                        </div>
                                        <div className="flex-1">
                                            <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Due Date</label>
                                            <input 
                                                type="date" 
                                                className="w-full p-2 bg-white border border-slate-200 rounded-lg outline-none focus:ring-2 focus:ring-indigo-500 text-sm"
                                                value={inst.due_date}
                                                onChange={(e) => {
                                                    const newInst = [...installments];
                                                    newInst[idx].due_date = e.target.value;
                                                    setInstallments(newInst);
                                                }}
                                                required
                                            />
                                        </div>
                                        {installments.length > 2 && (
                                            <button 
                                                type="button"
                                                onClick={() => {
                                                    const newCount = installments.length - 1;
                                                    setInstallments(calculateEqualInstallments(splittingFee.balance_amount, newCount, splittingFee.due_date, isAnnualProgram));
                                                }}
                                                className="p-2 text-rose-500 hover:bg-rose-50 rounded-lg"
                                            >
                                                <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" /></svg>
                                            </button>
                                        )}
                                    </div>
                                ))}
                            </div>

                            <div className="flex justify-between items-center mb-6 px-2">
                                {installments.length < maxInstallments ? (
                                    <button 
                                        type="button"
                                        onClick={() => {
                                            const newCount = installments.length + 1;
                                            setInstallments(calculateEqualInstallments(splittingFee.balance_amount, newCount, splittingFee.due_date, isAnnualProgram));
                                        }}
                                        className="text-xs font-bold text-indigo-600 hover:text-indigo-800 flex items-center gap-1"
                                    >
                                        <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 6v6m0 0v6m0-6h6m-6 0H6" /></svg>
                                        Add Installment
                                    </button>
                                ) : (
                                    <div className="text-[10px] font-bold text-slate-400 uppercase tracking-wider italic">Max {maxInstallments} installments reached</div>
                                )}
                                <div className="text-right">
                                    <div className="text-[10px] font-bold text-slate-500 uppercase">Total Allocated</div>
                                    <div className={`text-lg font-black ${
                                        Math.abs(installments.reduce((sum, i) => sum + parseFloat(i.amount || 0), 0) - splittingFee.balance_amount) < 0.01 
                                        ? 'text-emerald-600' : 'text-rose-600'
                                    }`}>
                                        Rs. {installments.reduce((sum, i) => sum + parseFloat(i.amount || 0), 0).toLocaleString()}
                                    </div>
                                </div>
                            </div>

                            <div className="flex gap-3">
                                <Button type="button" variant="secondary" className="flex-1" onClick={() => setSplittingFee(null)}>Cancel</Button>
                                <Button type="submit" className="flex-1">Create Installments</Button>
                            </div>
                        </form>
                    </Card>
                </div>
            )}

            {/* Fee Selection Modal for Voucher Generation */}
            {voucherModal && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-4">
                    <Card className="w-full max-w-lg shadow-2xl animate-in zoom-in-95 duration-200">
                        <div className="p-6 border-b border-slate-100 flex justify-between items-start bg-gradient-to-r from-indigo-50 to-slate-50">
                            <div>
                                <h3 className="font-bold text-slate-800 text-lg">Select Fees for Voucher</h3>
                                <p className="text-xs text-slate-500 mt-0.5">Choose which fee heads to include in this voucher.</p>
                            </div>
                            <button onClick={() => setVoucherModal(null)} className="text-slate-400 hover:text-slate-600 mt-0.5">
                                <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M6 18L18 6M6 6l12 12" /></svg>
                            </button>
                        </div>
                        <div className="p-6 space-y-3 max-h-[55vh] overflow-y-auto">
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pb-3 border-b border-slate-100">
                                <div>
                                    <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Voucher Generated Date</label>
                                    <input
                                        type="date"
                                        className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-indigo-500 outline-none text-xs font-semibold text-slate-800"
                                        value={voucherDates.generated_date}
                                        onChange={(e) => {
                                            const newGen = e.target.value;
                                            const defaults = getDefaultVoucherDates(newGen);
                                            setVoucherDates(prev => ({
                                                generated_date: newGen,
                                                due_date: (!prev.due_date || prev.due_date < newGen) ? defaults.due_date : prev.due_date
                                            }));
                                        }}
                                    />
                                </div>
                                <div>
                                    <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Due Date (Default 20th)</label>
                                    <input
                                        type="date"
                                        min={voucherDates.generated_date || undefined}
                                        className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-indigo-500 outline-none text-xs font-semibold text-slate-800"
                                        value={voucherDates.due_date}
                                        onChange={(e) => setVoucherDates(prev => ({ ...prev, due_date: e.target.value }))}
                                    />
                                </div>
                            </div>
                            {voucherModal.fees.length === 0 ? (
                                <p className="text-sm text-slate-400 italic text-center py-4">No eligible unpaid fees found for this semester.</p>
                            ) : (
                                voucherModal.fees.map(fee => (
                                    <label key={fee.id} className={`flex items-center gap-4 p-3 rounded-xl border cursor-pointer transition-all ${
                                        voucherModalSelected.includes(fee.id)
                                            ? 'bg-indigo-50 border-indigo-200 shadow-sm'
                                            : 'bg-slate-50 border-slate-100 opacity-60'
                                    }`}>
                                        <input
                                            type="checkbox"
                                            className="w-4 h-4 text-indigo-600 rounded border-slate-300 focus:ring-indigo-500 flex-shrink-0"
                                            checked={voucherModalSelected.includes(fee.id)}
                                            onChange={() => {
                                                setVoucherModalSelected(prev =>
                                                    prev.includes(fee.id)
                                                        ? prev.filter(id => id !== fee.id)
                                                        : [...prev, fee.id]
                                                );
                                            }}
                                        />
                                        <div className="flex-1 min-w-0">
                                            <div className="text-sm font-semibold text-slate-800 truncate">{fee.fee_head?.name || fee.remarks || 'Unknown Fee'}</div>
                                            {fee.fee_head?.name && fee.remarks && <div className="text-[10px] text-slate-400">{fee.remarks}</div>}
                                        </div>
                                        <div className="text-right flex-shrink-0">
                                            <div className="text-sm font-black text-slate-900">Rs. {Number(fee.balance_amount).toLocaleString()}</div>
                                            <div className="text-[10px] text-slate-400 uppercase">{fee.status}</div>
                                        </div>
                                    </label>
                                ))
                            )}
                        </div>
                        <div className="p-4 border-t border-slate-100 bg-slate-50 flex items-center justify-between gap-4">
                            <div className="text-sm">
                                <span className="text-slate-500 font-medium">Selected Total: </span>
                                <span className="font-black text-indigo-700">
                                    Rs. {voucherModal.fees
                                        .filter(f => voucherModalSelected.includes(f.id))
                                        .reduce((sum, f) => sum + Number(f.balance_amount), 0)
                                        .toLocaleString()}
                                </span>
                            </div>
                            <div className="flex gap-2">
                                <Button variant="secondary" size="sm" onClick={() => setVoucherModal(null)}>Cancel</Button>
                                <Button
                                    size="sm"
                                    className="bg-indigo-600 hover:bg-indigo-700 text-white font-bold"
                                    disabled={voucherModalSelected.length === 0}
                                    onClick={async () => {
                                        setVoucherModal(null);
                                        await handleGenerateVoucher(voucherModalSelected);
                                    }}
                                >
                                    Confirm &amp; Generate
                                </Button>
                            </div>
                        </div>
                    </Card>
                </div>
            )}

            {/* Edit Voucher Dates Modal */}
            {editingVoucher && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-4">
                    <Card className="w-full max-w-md shadow-2xl animate-in zoom-in-95 duration-200">
                        <div className="p-6 border-b border-slate-100 flex justify-between items-center bg-gradient-to-r from-indigo-50 to-slate-50">
                            <div>
                                <h3 className="font-bold text-slate-800 text-lg">Edit Voucher #{editingVoucher.voucher_number}</h3>
                                <p className="text-xs text-slate-500 mt-0.5">Update voucher generated date and due date.</p>
                            </div>
                            <button onClick={() => setEditingVoucher(null)} className="text-slate-400 hover:text-slate-600">
                                <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M6 18L18 6M6 6l12 12" /></svg>
                            </button>
                        </div>
                        <form onSubmit={handleUpdateVoucherDates} className="p-6 space-y-4">
                            <div>
                                <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Voucher Generated Date (Issue Date)</label>
                                <input
                                    type="date"
                                    required
                                    className="w-full p-3 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-indigo-500 outline-none text-sm font-semibold text-slate-800"
                                    value={editingVoucher.generated_date}
                                    onChange={(e) => {
                                        const newGen = e.target.value;
                                        const defaults = getDefaultVoucherDates(newGen);
                                        setEditingVoucher(prev => ({
                                            ...prev,
                                            generated_date: newGen,
                                            due_date: (!prev.due_date || prev.due_date < newGen) ? defaults.due_date : prev.due_date
                                        }));
                                    }}
                                />
                            </div>
                            <div>
                                <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Due Date</label>
                                <input
                                    type="date"
                                    required
                                    min={editingVoucher.generated_date || undefined}
                                    className="w-full p-3 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-indigo-500 outline-none text-sm font-semibold text-slate-800"
                                    value={editingVoucher.due_date}
                                    onChange={(e) => setEditingVoucher(prev => ({ ...prev, due_date: e.target.value }))}
                                />
                                <p className="text-[11px] text-slate-400 mt-1">Due date cannot be earlier than the generated date. Validity date defaults to the 25th.</p>
                            </div>
                            <div className="pt-2 flex gap-3">
                                <Button type="button" variant="secondary" className="flex-1" onClick={() => setEditingVoucher(null)}>Cancel</Button>
                                <Button type="submit" className="flex-1 bg-indigo-600 hover:bg-indigo-700 text-white font-bold">Save Dates</Button>
                            </div>
                        </form>
                    </Card>
                </div>
            )}
        </div>
    );
};

export default StudentLedgerDetail;

