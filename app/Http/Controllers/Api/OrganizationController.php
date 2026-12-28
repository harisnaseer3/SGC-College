<?php

namespace App\Http\Controllers\Api;

use Illuminate\Routing\Controllers\HasMiddleware;
use Illuminate\Routing\Controllers\Middleware;

use App\Http\Controllers\Controller;
use App\Http\Requests\Api\StoreOrganizationRequest;
use App\Http\Requests\Api\UpdateOrganizationRequest;
use App\Models\Organization;
use Illuminate\Http\JsonResponse;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;

class OrganizationController extends BaseController implements HasMiddleware
{
    use \App\Traits\CompressesImages;

    public static function middleware(): array
    {
        return [
            new Middleware('permission:view_organizations', only: ['index', 'show', 'getFormData', 'studentLedger', 'voucher', 'findByVoucher', 'allPayments']),
            new Middleware('permission:create_organizations', only: ['store', 'generate', 'manualAssign']),
            new Middleware('permission:edit_organizations', only: ['update', 'assignCourses']),
            new Middleware('role:super_admin', only: ['destroy']),
        ];
    }

    /**
     * Display a listing of the organizations.
     */
    public function index(): JsonResponse
    {
        try {
            $organizations = Organization::paginate(request('per_page', 10));
            return $this->sendResponse($organizations, 'Organizations retrieved successfully.');
        } catch (\Exception $e) {
            return $this->sendError('Failed to retrieve organizations.', ['error' => $e->getMessage()], 500);
        }
    }

    /**
     * Store a newly created organization in storage.
     */
    public function store(StoreOrganizationRequest $request): JsonResponse
    {
        try {
            $data = $request->validated();

            if ($request->hasFile('logo')) {
                $path = $this->compressAndStoreFile($request->file('logo'), 'logos/organizations');
                $data['logo_url'] = '/storage/' . $path;
            }

            $organization = Organization::create($data);
            
            return $this->sendResponse($organization, 'Organization created successfully.', 201);
        } catch (\Exception $e) {
            return $this->sendError('Failed to create organization.', ['error' => $e->getMessage()], 500);
        }
    }

    public function show(Organization $organization): JsonResponse
    {
        try {
            return $this->sendResponse($organization, 'Organization retrieved successfully.');
        } catch (\Exception $e) {
            return $this->sendError('Failed to retrieve organization.', ['error' => $e->getMessage()], 500);
        }
    }

    /**
     * Update the specified organization in storage.
     */
    public function update(UpdateOrganizationRequest $request, Organization $organization): JsonResponse
    {
        try {
            $data = $request->validated();

            if ($request->hasFile('logo')) {
                // Delete old logo if it exists
                if ($organization->logo_url) {
                    $oldPath = str_replace('/storage/', '', $organization->logo_url);
                    Storage::disk('public')->delete($oldPath);
                }

                $path = $this->compressAndStoreFile($request->file('logo'), 'logos/organizations');
                $data['logo_url'] = '/storage/' . $path;
            }

            $organization->update($data);
            
            return $this->sendResponse($organization, 'Organization updated successfully.');
        } catch (\Exception $e) {
            return $this->sendError('Failed to update organization.', ['error' => $e->getMessage()], 500);
        }
    }

    /**
     * Delete an organization and all data belonging to it (Super Admin only).
     */
    public function destroy(Organization $organization): JsonResponse
    {
        try {
            $orgId = $organization->id;

            DB::transaction(function () use ($organization, $orgId) {
                $campusIds = \App\Models\Campus::withoutGlobalScopes()
                    ->where('organization_id', $orgId)
                    ->pluck('id');

                if ($campusIds->isNotEmpty()) {
                    \App\Models\SuspenseEntry::withoutGlobalScopes()->whereIn('campus_id', $campusIds)->delete();
                    \App\Models\CampusBankAccount::withoutGlobalScopes()->whereIn('campus_id', $campusIds)->delete();
                    \App\Models\Section::withoutGlobalScopes()->whereIn('campus_id', $campusIds)->delete();
                    \App\Models\AcademicClass::withoutGlobalScopes()->whereIn('campus_id', $campusIds)->delete();
                    \App\Models\Course::withoutGlobalScopes()->whereIn('campus_id', $campusIds)->delete();
                    \App\Models\Program::withoutGlobalScopes()->whereIn('campus_id', $campusIds)->delete();
                    \App\Models\AcademicBatch::withoutGlobalScopes()->whereIn('campus_id', $campusIds)->delete();
                    \App\Models\FeeStructure::withoutGlobalScopes()->whereIn('campus_id', $campusIds)->delete();
                    \App\Models\FeeHead::withoutGlobalScopes()->whereIn('campus_id', $campusIds)->delete();
                    \App\Models\FeeFinePolicy::withoutGlobalScopes()->whereIn('campus_id', $campusIds)->delete();
                }

                \App\Models\FeePayment::withoutGlobalScopes()->where('organization_id', $orgId)->delete();
                \App\Models\GeneratedVoucher::withoutGlobalScopes()->where('organization_id', $orgId)->delete();
                \App\Models\StudentFee::withoutGlobalScopes()->where('organization_id', $orgId)->delete();
                \App\Models\Student::withoutGlobalScopes()->where('organization_id', $orgId)->delete();
                \App\Models\ExtraIncome::withoutGlobalScopes()->where('organization_id', $orgId)->delete();
                \App\Models\Expense::withoutGlobalScopes()->where('organization_id', $orgId)->delete();
                \App\Models\IncomeCategory::withoutGlobalScopes()->where('organization_id', $orgId)->delete();
                \App\Models\ExpenseCategory::withoutGlobalScopes()->where('organization_id', $orgId)->delete();

                \App\Models\User::withoutGlobalScopes()
                    ->where('organization_id', $orgId)
                    ->whereDoesntHave('roles', fn($q) => $q->where('name', 'super_admin'))
                    ->delete();

                \App\Models\Campus::withoutGlobalScopes()->where('organization_id', $orgId)->delete();

                if ($organization->logo_url) {
                    $oldPath = str_replace('/storage/', '', $organization->logo_url);
                    Storage::disk('public')->delete($oldPath);
                }

                $organization->delete();
            });

            return $this->sendResponse(null, 'Organization and all its associated data deleted successfully.');
        } catch (\Exception $e) {
            return $this->sendError('Failed to delete organization.', ['error' => $e->getMessage()], 500);
        }
    }
}
