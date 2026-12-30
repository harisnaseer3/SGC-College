<?php

namespace App\Console\Commands;

use App\Models\GeneratedVoucher;
use App\Models\StudentFee;
use App\Services\FeeService;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;

class SyncPaidVouchers extends Command
{
    protected $signature = 'fees:sync-paid-vouchers';
    protected $description = 'Create GeneratedVoucher records for existing paid/partial StudentFee rows that have no voucher_number';

    public function handle(FeeService $feeService): int
    {
        $fees = StudentFee::withoutGlobalScopes()
            ->whereNull('deleted_at')
            ->whereNull('voucher_number')
            ->where('paid_amount', '>', 0)
            ->where('status', '!=', 'carried_forward')
            ->get();

        if ($fees->isEmpty()) {
            $this->info('No unvouchered paid fees found.');
            return 0;
        }

        $grouped = $fees->groupBy(fn($f) => $f->student_id . '_' . ($f->semester_number ?: 1));
        $created = 0;

        DB::transaction(function () use ($grouped, $feeService, &$created) {
            foreach ($grouped as $groupFees) {
                $first = $groupFees->first();
                $vNum = $feeService->generateNextVoucherNumber();
                $totalAmt = $groupFees->sum('amount');
                $totalFine = $groupFees->sum('fine_amount');
                $totalDisc = $groupFees->sum('discount_amount');
                $totalPaid = $groupFees->sum('paid_amount');
                $totalBal = $groupFees->sum('balance_amount');

                GeneratedVoucher::create([
                    'organization_id' => $first->organization_id,
                    'campus_id' => $first->campus_id,
                    'student_id' => $first->student_id,
                    'voucher_number' => $vNum,
                    'due_date' => $first->due_date ?? now(),
                    'semester_number' => $first->semester_number ?: 1,
                    'amount' => $totalAmt,
                    'arrears_amount' => 0.00,
                    'fine_amount' => $totalFine,
                    'discount_amount' => $totalDisc,
                    'paid_amount' => $totalPaid,
                    'balance_amount' => $totalBal,
                    'status' => $totalBal <= 0 ? 'paid' : ($totalPaid > 0 ? 'partial' : 'unpaid'),
                    'created_at' => $first->updated_at ?? now(),
                ]);

                foreach ($groupFees as $f) {
                    $f->update(['voucher_number' => $vNum]);
                }
                $created++;
            }
        });

        $this->info("Created {$created} voucher(s) for unvouchered paid fees.");
        return 0;
    }
}
