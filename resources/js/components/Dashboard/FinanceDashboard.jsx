import React, { useState, useEffect } from 'react';
import axios from 'axios';
import {
    AreaChart, Area,
    BarChart, Bar,
    PieChart, Pie, Cell,
    XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Legend
} from 'recharts';

const fmt = (n) => Number(n ?? 0).toLocaleString();
const fmtRs = (n) => `Rs. ${Number(n ?? 0).toLocaleString()}`;

const VOUCHER_COLORS = ['#10b981', '#ef4444', '#f59e0b'];

const CustomTooltip = ({ active, payload, label }) => {
    if (!active || !payload?.length) return null;
    return (
        <div className="bg-white border border-slate-200 rounded-xl px-4 py-3 shadow-xl text-xs">
            <p className="font-bold text-slate-800 mb-1.5">{label}</p>
            {payload.map((p, i) => (
                <p key={i} style={{ color: p.color }} className="font-semibold flex items-center justify-between gap-4">
                    <span>{p.name}:</span>
                    <span>{fmtRs(p.value)}</span>
                </p>
            ))}
        </div>
    );
};

function KpiCard({ label, value, sub, gradient, icon }) {
    return (
        <div className={`rounded-2xl p-5 text-white ${gradient} shadow-lg relative overflow-hidden`}>
            <div className="absolute -right-4 -top-4 w-24 h-24 bg-white/10 rounded-full" />
            <div className="absolute -right-2 -bottom-6 w-16 h-16 bg-white/10 rounded-full" />
            <div className="relative z-10">
                <div className="w-9 h-9 bg-white/20 rounded-xl flex items-center justify-center mb-3">
                    <svg className="w-5 h-5 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d={icon} />
                    </svg>
                </div>
                <p className="text-white/80 text-[11px] font-bold uppercase tracking-wider">{label}</p>
                <p className="text-2xl font-extrabold mt-1 tracking-tight">{value}</p>
                {sub && <p className="text-white/75 text-xs mt-1 font-medium">{sub}</p>}
            </div>
        </div>
    );
}

export default function FinanceDashboard() {
    const [data, setData] = useState(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState(null);
    const [selectedCampus, setSelectedCampus] = useState('');
    const [includeStruckOff, setIncludeStruckOff] = useState(true);
    const [filterType, setFilterType] = useState('monthly');
    const [selectedMonth, setSelectedMonth] = useState(() => {
        const d = new Date();
        d.setMonth(d.getMonth() - 1);
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    });
    const [startDate, setStartDate] = useState('');
    const [endDate, setEndDate] = useState('');

    const fetchStats = async (campusId = selectedCampus, struckOff = includeStruckOff) => {
        setLoading(true);
        setError(null);
        try {
            const params = {
                include_struck_off: struckOff,
                filter_type: filterType,
            };
            if (campusId) params.campus_id = campusId;
            if (filterType === 'monthly' && selectedMonth) params.month = selectedMonth;
            if (filterType === 'date_range') {
                if (startDate) params.start_date = startDate;
                if (endDate) params.end_date = endDate;
            }
            const res = await axios.get('/api/finance-dashboard/stats', { params });
            setData(res.data.data);
        } catch (err) {
            setError(err.response?.data?.message || 'Failed to load finance dashboard statistics.');
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        fetchStats(selectedCampus, includeStruckOff);
    }, [selectedCampus, includeStruckOff, filterType, selectedMonth, startDate, endDate]);

    if (loading) {
        return (
            <div className="min-h-[60vh] flex flex-col items-center justify-center">
                <div className="w-12 h-12 border-4 border-indigo-600 border-t-transparent rounded-full animate-spin mb-4" />
                <p className="text-slate-500 font-bold text-sm uppercase tracking-widest animate-pulse">
                    Aggregating Cross-Campus Financial Data...
                </p>
            </div>
        );
    }

    if (error) {
        return (
            <div className="bg-rose-50 border border-rose-200 rounded-2xl p-8 text-center">
                <p className="text-rose-700 font-bold text-lg mb-2">Unable to Load Finance Dashboard</p>
                <p className="text-rose-600 text-sm mb-4">{error}</p>
                <button
                    onClick={fetchStats}
                    className="px-4 py-2 bg-rose-600 text-white rounded-xl text-sm font-bold hover:bg-rose-700 transition"
                >
                    Retry
                </button>
            </div>
        );
    }

    const { student_stats, fee_stats, voucher_stats, bank_stats, financial_overview, campuses = [] } = data;
    const activeCampusName = selectedCampus
        ? campuses.find(c => String(c.id) === String(selectedCampus))?.name || 'Selected Campus'
        : `All ${financial_overview.total_campuses} Campuses`;

    const voucherPieData = [
        { name: 'Paid', value: voucher_stats.paid_count },
        { name: 'Unpaid', value: voucher_stats.unpaid_count },
        { name: 'Partial', value: voucher_stats.partial_count },
    ].filter(d => d.value > 0);

    const studentStatuses = [
        { label: 'Enrolled', count: student_stats.enrolled, color: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
        { label: 'Promoted', count: student_stats.promoted, color: 'bg-indigo-50 text-indigo-700 border-indigo-200' },
        { label: 'Passed Out', count: student_stats.passed_out, color: 'bg-sky-50 text-sky-700 border-sky-200' },
        { label: 'Struck Off', count: student_stats.struck_off, color: 'bg-rose-50 text-rose-700 border-rose-200' },
        { label: 'Transferred', count: student_stats.transferred, color: 'bg-amber-50 text-amber-700 border-amber-200' },
        { label: 'Pending', count: student_stats.pending, color: 'bg-slate-100 text-slate-700 border-slate-200' },
    ];

    const handlePrint = () => {
        window.print();
    };

    const periodLabel = filterType === 'monthly'
        ? `Month: ${selectedMonth}`
        : filterType === 'date_range'
            ? `Period: ${startDate || '...'} to ${endDate || '...'}`
            : 'All Time';

    return (
        <div className="space-y-6 pb-10 print:pb-0">
            {/* Print-Only Header */}
            <div className="hidden print:block border-b-2 border-slate-800 pb-3 mb-4">
                <div className="flex justify-between items-end">
                    <div>
                        <h1 className="text-xl font-extrabold text-slate-900">Finance Dashboard Report</h1>
                        <p className="text-xs text-slate-600 mt-0.5">
                            Scope: {activeCampusName} | {periodLabel} | Struck Off: {includeStruckOff ? 'Included' : 'Excluded'}
                        </p>
                    </div>
                    <p className="text-xs text-slate-500">Printed: {new Date().toLocaleString()}</p>
                </div>
            </div>

            {/* Header */}
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 print:hidden">
                <div>
                    <div className="flex items-center gap-2.5">
                        <span className="px-2.5 py-1 bg-indigo-100 text-indigo-700 text-[10px] font-extrabold uppercase tracking-wider rounded-full">
                            {activeCampusName}
                        </span>
                        <span className="text-xs text-slate-400 font-medium">Executive Financial Overview</span>
                    </div>
                    <h1 className="text-3xl font-bold text-slate-900 tracking-tight mt-1">Finance Dashboard</h1>
                </div>
                <div className="flex flex-wrap items-center gap-3 self-start sm:self-auto">
                    <select
                        value={filterType}
                        onChange={(e) => setFilterType(e.target.value)}
                        className="px-3.5 py-2 bg-white border border-slate-200 text-slate-700 rounded-xl text-xs font-bold shadow-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    >
                        <option value="all">All Time</option>
                        <option value="monthly">Monthly</option>
                        <option value="date_range">Date Range</option>
                    </select>
                    {filterType === 'monthly' && (
                        <input
                            type="month"
                            value={selectedMonth}
                            onChange={(e) => setSelectedMonth(e.target.value)}
                            className="px-3 py-1.5 bg-white border border-slate-200 text-slate-700 rounded-xl text-xs font-bold shadow-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                        />
                    )}
                    {filterType === 'date_range' && (
                        <div className="flex items-center gap-1.5">
                            <input
                                type="date"
                                value={startDate}
                                onChange={(e) => setStartDate(e.target.value)}
                                className="px-3 py-1.5 bg-white border border-slate-200 text-slate-700 rounded-xl text-xs font-bold shadow-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                            />
                            <span className="text-xs text-slate-400 font-bold">to</span>
                            <input
                                type="date"
                                value={endDate}
                                onChange={(e) => setEndDate(e.target.value)}
                                className="px-3 py-1.5 bg-white border border-slate-200 text-slate-700 rounded-xl text-xs font-bold shadow-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                            />
                        </div>
                    )}
                    <label className="inline-flex items-center gap-2 px-3.5 py-2 bg-white border border-slate-200 text-slate-700 rounded-xl text-xs font-bold shadow-sm cursor-pointer select-none">
                        <input
                            type="checkbox"
                            checked={includeStruckOff}
                            onChange={(e) => setIncludeStruckOff(e.target.checked)}
                            className="w-4 h-4 text-indigo-600 rounded border-slate-300 focus:ring-indigo-500"
                        />
                        Include Struck Off
                    </label>
                    <select
                        value={selectedCampus}
                        onChange={(e) => setSelectedCampus(e.target.value)}
                        className="px-3.5 py-2 bg-white border border-slate-200 text-slate-700 rounded-xl text-xs font-bold shadow-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    >
                        <option value="">All Campuses</option>
                        {campuses.map((c) => (
                            <option key={c.id} value={c.id}>{c.name}</option>
                        ))}
                    </select>
                    <button
                        onClick={() => fetchStats(selectedCampus, includeStruckOff)}
                        className="inline-flex items-center gap-2 px-4 py-2 bg-white border border-slate-200 text-slate-700 rounded-xl text-xs font-bold hover:bg-slate-50 shadow-sm transition"
                    >
                        <svg className="w-4 h-4 text-indigo-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
                        </svg>
                        Refresh
                    </button>
                </div>
            </div>

            {/* Section 1: Core Fee & Recovery KPIs */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4 print:hidden">
                <KpiCard
                    label="Total Receivable"
                    value={fmtRs(fee_stats.total_receivable)}
                    sub={`Includes ${fmtRs(fee_stats.previous_receivables)} arrears`}
                    gradient="bg-gradient-to-br from-indigo-600 to-violet-700"
                    icon="M12 8c-1.657 0-3 1.343-3 3s1.343 3 3 3 3-1.343 3-3-1.343-3-3-3z M12 2C6.477 2 2 6.477 2 12s4.477 10 10 10 10-4.477 10-10S17.523 2 12 2z"
                />
                <KpiCard
                    label="Total Received"
                    value={fmtRs(fee_stats.total_received)}
                    sub={`${fee_stats.fee_recovery_rate}% Fee Recovery Rate`}
                    gradient="bg-gradient-to-br from-emerald-500 to-teal-700"
                    icon="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z"
                />
                <KpiCard
                    label="Outstanding Balance"
                    value={fmtRs(fee_stats.outstanding_balance)}
                    sub={`${voucher_stats.overdue_count} overdue vouchers`}
                    gradient="bg-gradient-to-br from-rose-500 to-pink-700"
                    icon="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
                />
                <KpiCard
                    label="Previous Receivables"
                    value={fmtRs(filterType !== 'all' ? (fee_stats.prior_pending_balance || fee_stats.previous_receivables) : fee_stats.previous_receivables)}
                    sub={filterType !== 'all' ? `Unpaid from prior months (Arrears: ${fmtRs(fee_stats.previous_receivables)})` : 'Rolled-over arrears'}
                    gradient="bg-gradient-to-br from-amber-500 to-orange-600"
                    icon="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z"
                />
                <KpiCard
                    label="Net Cash Position"
                    value={fmtRs(financial_overview.net_cash_position)}
                    sub={`Expenses: ${fmtRs(financial_overview.total_expenses)}`}
                    gradient="bg-gradient-to-br from-slate-800 to-slate-900"
                    icon="M3 6l3 1m0 0l-3 9a5.002 5.002 0 006.001 0M6 7l3 9M6 7l6-2m6 2l3-1m-3 1l-3 9a5.002 5.002 0 006.001 0M18 7l3 9m-3-9l-6-2m0-2v2m0 16V5m0 16H9m3 0h3"
                />
            </div>

            {/* Section 2: Financial Overview & Student Statistics */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 print:hidden">
                {/* Financial Overview Card */}
                <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm p-6">
                    <h2 className="text-sm font-extrabold text-slate-800 uppercase tracking-wider mb-4">
                        Organization Financial Overview
                    </h2>
                    <div className="space-y-3">
                        <div className="flex items-center justify-between p-3 rounded-xl bg-emerald-50/70 border border-emerald-100">
                            <span className="text-xs font-bold text-emerald-800">Fee Payments Collected</span>
                            <span className="text-sm font-extrabold text-emerald-700">{fmtRs(financial_overview.total_fee_collected)}</span>
                        </div>
                        <div className="flex items-center justify-between p-3 rounded-xl bg-sky-50/70 border border-sky-100">
                            <span className="text-xs font-bold text-sky-800">Extra Income</span>
                            <span className="text-sm font-extrabold text-sky-700">{fmtRs(financial_overview.total_extra_income)}</span>
                        </div>
                        <div className="flex items-center justify-between p-3 rounded-xl bg-rose-50/70 border border-rose-100">
                            <span className="text-xs font-bold text-rose-800">Total Expenses</span>
                            <span className="text-sm font-extrabold text-rose-700">- {fmtRs(financial_overview.total_expenses)}</span>
                        </div>
                        <div className="flex items-center justify-between p-3.5 rounded-xl bg-slate-900 text-white">
                            <span className="text-xs font-bold uppercase tracking-wider">Net Cash Position</span>
                            <span className="text-base font-extrabold">{fmtRs(financial_overview.net_cash_position)}</span>
                        </div>
                    </div>
                </div>

                {/* Student Statistics Card */}
                <div className="lg:col-span-2 bg-white rounded-2xl border border-slate-200/80 shadow-sm p-6">
                    <div className="flex items-center justify-between mb-4">
                        <div>
                            <h2 className="text-sm font-extrabold text-slate-800 uppercase tracking-wider">
                                Student Statistics (All Campuses)
                            </h2>
                            <p className="text-xs text-slate-400 mt-0.5">Categorized by current academic status</p>
                        </div>
                        <div className="text-right">
                            <span className="text-xs font-bold text-slate-400 uppercase">Total Students</span>
                            <p className="text-2xl font-extrabold text-indigo-600">{fmt(student_stats.total)}</p>
                        </div>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 mt-4">
                        {studentStatuses.map((s) => (
                            <div key={s.label} className={`p-3.5 rounded-xl border ${s.color}`}>
                                <p className="text-[11px] font-bold uppercase tracking-wider opacity-80">{s.label}</p>
                                <p className="text-xl font-extrabold mt-1">{fmt(s.count)}</p>
                            </div>
                        ))}
                    </div>
                </div>
            </div>

            {/* Section 3: Monthly Fee Trend & Voucher Statistics */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 print:hidden">
                {/* Monthly Fee Trend Chart */}
                <div className="lg:col-span-2 bg-white rounded-2xl border border-slate-200/80 shadow-sm p-6">
                    <h2 className="text-sm font-extrabold text-slate-800 uppercase tracking-wider mb-1">
                        Monthly Fee Collection Trend
                    </h2>
                    <p className="text-xs text-slate-400 mb-4">Receivable vs Received vs Outstanding across all campuses</p>
                    <div className="h-72">
                        <ResponsiveContainer width="100%" height="100%">
                            <AreaChart data={fee_stats.monthly_trend}>
                                <defs>
                                    <linearGradient id="colorRec" x1="0" y1="0" x2="0" y2="1">
                                        <stop offset="5%" stopColor="#6366f1" stopOpacity={0.25} />
                                        <stop offset="95%" stopColor="#6366f1" stopOpacity={0} />
                                    </linearGradient>
                                    <linearGradient id="colorPaid" x1="0" y1="0" x2="0" y2="1">
                                        <stop offset="5%" stopColor="#10b981" stopOpacity={0.25} />
                                        <stop offset="95%" stopColor="#10b981" stopOpacity={0} />
                                    </linearGradient>
                                </defs>
                                <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
                                <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#64748b' }} />
                                <YAxis tick={{ fontSize: 11, fill: '#64748b' }} tickFormatter={(v) => `${(v / 1000).toFixed(0)}k`} />
                                <Tooltip content={<CustomTooltip />} />
                                <Legend wrapperStyle={{ fontSize: '12px' }} />
                                <Area type="monotone" dataKey="receivable" name="Receivable" stroke="#6366f1" strokeWidth={2} fillOpacity={1} fill="url(#colorRec)" />
                                <Area type="monotone" dataKey="received" name="Received" stroke="#10b981" strokeWidth={2} fillOpacity={1} fill="url(#colorPaid)" />
                                <Area type="monotone" dataKey="outstanding" name="Outstanding" stroke="#ef4444" strokeWidth={2} fill="none" />
                            </AreaChart>
                        </ResponsiveContainer>
                    </div>
                </div>

                {/* Voucher Statistics */}
                <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm p-6 flex flex-col justify-between">
                    <div>
                        <h2 className="text-sm font-extrabold text-slate-800 uppercase tracking-wider mb-1">
                            Voucher Statistics
                        </h2>
                        <p className="text-xs text-slate-400 mb-3">
                            Total Generated: <span className="font-bold text-slate-700">{fmt(voucher_stats.total_count)}</span> ({fmtRs(voucher_stats.total_amount)})
                        </p>
                    </div>
                    <div className="h-44">
                        <ResponsiveContainer width="100%" height="100%">
                            <PieChart>
                                <Pie data={voucherPieData} dataKey="value" nameKey="name" cx="50%" cy="50%" innerRadius={42} outerRadius={68} paddingAngle={3}>
                                    {voucherPieData.map((_, idx) => (
                                        <Cell key={idx} fill={VOUCHER_COLORS[idx % VOUCHER_COLORS.length]} />
                                    ))}
                                </Pie>
                                <Tooltip />
                            </PieChart>
                        </ResponsiveContainer>
                    </div>
                    <div className="space-y-2 mt-2 text-xs">
                        <div className="flex justify-between items-center p-2 rounded-lg bg-emerald-50">
                            <span className="font-bold text-emerald-700">Paid ({fmt(voucher_stats.paid_count)})</span>
                            <span className="font-extrabold text-emerald-800">{fmtRs(voucher_stats.paid_amount)}</span>
                        </div>
                        <div className="flex justify-between items-center p-2 rounded-lg bg-rose-50">
                            <span className="font-bold text-rose-700">Unpaid ({fmt(voucher_stats.unpaid_count)})</span>
                            <span className="font-extrabold text-rose-800">{fmtRs(voucher_stats.unpaid_amount)}</span>
                        </div>
                        <div className="flex justify-between items-center p-2 rounded-lg bg-amber-50">
                            <span className="font-bold text-amber-700">Partial ({fmt(voucher_stats.partial_count)})</span>
                            <span className="font-extrabold text-amber-800">{fmtRs(voucher_stats.partial_amount)}</span>
                        </div>
                    </div>
                </div>
            </div>

            {/* Section 4: Campus-wise Fee Breakdown */}
            <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm p-6">
                <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 mb-5">
                    <div>
                        <h2 className="text-sm font-extrabold text-slate-800 uppercase tracking-wider">
                            Campus-Wise Fee Recovery Breakdown
                        </h2>
                        <p className="text-xs text-slate-400 mt-0.5">Receivable, received, and outstanding amounts across campuses</p>
                    </div>
                    <div className="flex flex-wrap items-center gap-3">
                        <div className="px-3.5 py-2 rounded-xl bg-amber-50 border border-amber-100">
                            <span className="text-[10px] font-bold text-amber-600 uppercase block">Total Arrears</span>
                            <span className="text-sm font-extrabold text-amber-700">{fmtRs(fee_stats.previous_receivables)}</span>
                        </div>
                        <div className="px-3.5 py-2 rounded-xl bg-indigo-50 border border-indigo-100">
                            <span className="text-[10px] font-bold text-indigo-500 uppercase block">Total Receivable</span>
                            <span className="text-sm font-extrabold text-indigo-700">{fmtRs(fee_stats.total_receivable)}</span>
                        </div>
                        <div className="px-3.5 py-2 rounded-xl bg-emerald-50 border border-emerald-100">
                            <span className="text-[10px] font-bold text-emerald-600 uppercase block">Total Received</span>
                            <span className="text-sm font-extrabold text-emerald-700">{fmtRs(fee_stats.total_received)}</span>
                        </div>
                        <div className="px-3.5 py-2 rounded-xl bg-rose-50 border border-rose-100">
                            <span className="text-[10px] font-bold text-rose-600 uppercase block">Total Outstanding</span>
                            <span className="text-sm font-extrabold text-rose-700">{fmtRs(fee_stats.outstanding_balance)}</span>
                        </div>
                        <button
                            onClick={handlePrint}
                            className="print:hidden inline-flex items-center gap-2 px-4 py-2 bg-indigo-600 text-white rounded-xl text-xs font-bold hover:bg-indigo-700 shadow-sm transition"
                        >
                            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M17 17h2a2 2 0 002-2v-4a2 2 0 00-2-2H5a2 2 0 00-2 2v4a2 2 0 002 2h2m2 4h6a2 2 0 002-2v-4a2 2 0 00-2-2H9a2 2 0 00-2 2v4a2 2 0 002 2zm8-12V5a2 2 0 00-2-2H9a2 2 0 00-2 2v4h10z" />
                            </svg>
                            Print Report
                        </button>
                    </div>
                </div>
                <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                        <thead>
                            <tr className="border-b border-slate-200 text-[11px] font-bold text-slate-400 uppercase tracking-wider">
                                <th className="py-3 px-4">Campus</th>
                                <th className="py-3 px-4 text-center">Vouchers</th>
                                <th className="py-3 px-4 text-right">Vouchers Amount</th>
                                <th className="py-3 px-4 text-right">Arrears</th>
                                <th className="py-3 px-4 text-right">Total Receivables</th>
                                <th className="py-3 px-4 text-right">Received</th>
                                <th className="py-3 px-4 text-right">Balance</th>
                                <th className="py-3 px-4 w-44">Recovery Rate</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 text-sm">
                            {fee_stats.by_campus.map((c) => (
                                <tr key={c.campus_id} className="hover:bg-slate-50/70 transition">
                                    <td className="py-3 px-4 font-semibold text-slate-800">{c.campus_name}</td>
                                    <td className="py-3 px-4 text-center font-medium text-slate-600">{fmt(c.vouchers_count)}</td>
                                    <td className="py-3 px-4 text-right font-bold text-slate-900">{fmtRs(c.voucher_amount)}</td>
                                    <td className="py-3 px-4 text-right font-bold text-amber-600">{fmtRs(c.arrears)}</td>
                                    <td className="py-3 px-4 text-right font-bold text-indigo-600">{fmtRs(c.receivable)}</td>
                                    <td className="py-3 px-4 text-right font-bold text-fuchsia-600">{fmtRs(c.received)}</td>
                                    <td className="py-3 px-4 text-right font-bold text-rose-600">{fmtRs(c.outstanding)}</td>
                                    <td className="py-3 px-4">
                                        <div className="flex items-center gap-2">
                                            <div className="flex-1 h-2 bg-slate-100 rounded-full overflow-hidden">
                                                <div
                                                    className="h-full bg-indigo-600 rounded-full"
                                                    style={{ width: `${Math.min(100, c.recovery_rate)}%` }}
                                                />
                                            </div>
                                            <span className="text-xs font-extrabold text-slate-700 w-11 text-right">{c.recovery_rate}%</span>
                                        </div>
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            </div>

            {/* Section 5: Bank Account & Suspense Statistics */}
            <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm p-6">
                <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 mb-5">
                    <div>
                        <h2 className="text-sm font-extrabold text-slate-800 uppercase tracking-wider">
                            Bank Accounts & Suspense Reconciliation
                        </h2>
                        <p className="text-xs text-slate-400 mt-0.5">Available balances, pending suspense, and reconciled amounts across all campuses</p>
                    </div>
                    <div className="flex flex-wrap gap-3">
                        <div className="px-3.5 py-2 rounded-xl bg-amber-50 border border-amber-100">
                            <span className="text-[10px] font-bold text-amber-600 uppercase block">Total Arrears</span>
                            <span className="text-sm font-extrabold text-amber-700">{fmtRs(fee_stats.previous_receivables)}</span>
                        </div>
                        <div className="px-3.5 py-2 rounded-xl bg-indigo-50 border border-indigo-100">
                            <span className="text-[10px] font-bold text-indigo-500 uppercase block">Total Bank Balance</span>
                            <span className="text-sm font-extrabold text-indigo-700">{fmtRs(bank_stats.total_available_balance)}</span>
                        </div>
                        <div className="px-3.5 py-2 rounded-xl bg-amber-50 border border-amber-100">
                            <span className="text-[10px] font-bold text-amber-600 uppercase block">In Suspense</span>
                            <span className="text-sm font-extrabold text-amber-700">{fmtRs(bank_stats.total_suspense_amount)}</span>
                        </div>
                        <div className="px-3.5 py-2 rounded-xl bg-emerald-50 border border-emerald-100">
                            <span className="text-[10px] font-bold text-emerald-600 uppercase block">Reconciled</span>
                            <span className="text-sm font-extrabold text-emerald-700">{fmtRs(bank_stats.total_reconciled_amount)}</span>
                        </div>
                    </div>
                </div>

                <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                        <thead>
                            <tr className="border-b border-slate-200 text-[11px] font-bold text-slate-400 uppercase tracking-wider">
                                <th className="py-3 px-4">Campus</th>
                                <th className="py-3 px-4">Bank & Account</th>
                                <th className="py-3 px-4 text-right">Fee Deposits</th>
                                <th className="py-3 px-4 text-right">In Suspense</th>
                                <th className="py-3 px-4 text-right">Reconciled</th>
                                <th className="py-3 px-4 text-right">Available Balance</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 text-sm">
                            {bank_stats.accounts.length === 0 ? (
                                <tr>
                                    <td colSpan="6" className="py-6 text-center text-slate-400 text-xs">No bank accounts configured.</td>
                                </tr>
                            ) : (
                                bank_stats.accounts.map((acc) => (
                                    <tr key={acc.id} className="hover:bg-slate-50/70 transition">
                                        <td className="py-3 px-4 font-semibold text-slate-700">{acc.campus_name}</td>
                                        <td className="py-3 px-4">
                                            <div className="font-bold text-slate-800">{acc.bank_name} — {acc.account_title}</div>
                                            <div className="text-xs text-slate-400">{acc.account_number}</div>
                                        </td>
                                        <td className="py-3 px-4 text-right font-semibold text-slate-700">{fmtRs(acc.deposited_amount)}</td>
                                        <td className="py-3 px-4 text-right font-bold text-amber-600">
                                            {fmtRs(acc.suspense_amount)}
                                            {acc.pending_suspense_count > 0 && (
                                                <span className="ml-1.5 text-[10px] bg-amber-100 text-amber-700 px-1.5 py-0.5 rounded-full">
                                                    {acc.pending_suspense_count}
                                                </span>
                                            )}
                                        </td>
                                        <td className="py-3 px-4 text-right font-semibold text-emerald-600">{fmtRs(acc.reconciled_amount)}</td>
                                        <td className="py-3 px-4 text-right font-extrabold text-indigo-700">{fmtRs(acc.available_balance)}</td>
                                    </tr>
                                ))
                            )}
                        </tbody>
                    </table>
                </div>
            </div>
        </div>
    );
}
