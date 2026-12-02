import React, { useState, useEffect, useCallback } from 'react';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { api } from '../api/client';
import { ConfirmModal } from '../components/ConfirmModal';
import { Save, MapPin, Trash2 } from 'lucide-react';

export function ProfilePage() {
  const { user, refreshUser } = useAuth();
  const toast = useToast();
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [storeName, setStoreName] = useState('');
  const [storeDesc, setStoreDesc] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});
  const [addresses, setAddresses] = useState([]);
  const [saving, setSaving] = useState(false);
  const [success, setSuccess] = useState(false);
  const [deleteAddressId, setDeleteAddressId] = useState(null);

  const loadAddresses = useCallback(async () => {
    try {
      const data = await api.getAddresses();
      setAddresses(data || []);
    } catch (e) {
      console.error(e);
    }
  }, []);

  useEffect(() => {
    if (user) {
      setName(user.name || '');
      setPhone(user.phone || '');
      setStoreName(user.storeName || '');
      setStoreDesc(user.storeDescription || '');
      loadAddresses();
    }
  }, [user, loadAddresses]);

  const validateProfile = () => {
    const errs = {};
    if (!name.trim() || name.trim().length < 2) {
      errs.name = 'Full Name must be at least 2 characters';
    }
    if (phone.trim() && !/^[6-9]\d{9}$/.test(phone.trim())) {
      errs.phone = 'Enter a valid 10-digit Indian mobile number';
    }
    if (user?.role === 'SELLER' && storeName.trim().length < 2) {
      errs.storeName = 'Store / Brand Name must be at least 2 characters';
    }
    setFieldErrors(errs);
    return Object.keys(errs).length === 0;
  };

  const handleUpdate = async (e) => {
    e.preventDefault();
    if (!validateProfile()) return;
    try {
      setSaving(true);
      await api.updateProfile({
        name: name.trim(),
        phone: phone.trim(),
        storeName: user.role === 'SELLER' ? storeName.trim() : undefined,
        storeDescription: user.role === 'SELLER' ? storeDesc.trim() : undefined,
      });
      await refreshUser();
      setSuccess(true);
      toast.success('Profile updated successfully!');
      setTimeout(() => setSuccess(false), 3000);
    } catch (err) {
      toast.error(err.message || 'Failed to update profile');
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmDeleteAddress = async () => {
    if (!deleteAddressId) return;
    const id = deleteAddressId;
    setDeleteAddressId(null);
    try {
      await api.deleteAddress(id);
      toast.info('Address deleted');
      loadAddresses();
    } catch (e) {
      toast.error(e.message || 'Failed to delete address');
    }
  };

  return (
    <div className="max-w-4xl mx-auto px-4 py-6 space-y-6">
      <div className="pb-3 border-b border-gray-200">
        <h1 className="text-xl font-bold text-gray-900 tracking-tight">Personal Information</h1>
        <p className="text-xs text-sk-muted">Manage your profile details and saved shipping addresses</p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-12 gap-6">
        {/* Left Form: Personal Details */}
        <div className="md:col-span-7 bg-white rounded-xs p-6 shadow-xs border border-gray-200 space-y-4">
          <form onSubmit={handleUpdate} noValidate className="space-y-4 text-xs">
            {success && (
              <div role="status" className="p-3 bg-green-50 text-sk-green font-bold rounded border border-green-200">
                Profile updated successfully!
              </div>
            )}

            <div>
              <label htmlFor="profile-name" className="block font-bold text-gray-700 mb-1">Full Name</label>
              <input
                id="profile-name"
                type="text"
                required
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                  if (fieldErrors.name) setFieldErrors((p) => ({ ...p, name: '' }));
                }}
                aria-invalid={Boolean(fieldErrors.name)}
                aria-describedby={fieldErrors.name ? 'profile-name-err' : undefined}
                className={`w-full p-2.5 border rounded focus:outline-none ${
                  fieldErrors.name ? 'border-rose-500' : 'border-gray-300 focus:border-sk-navy'
                }`}
              />
              {fieldErrors.name && (
                <p id="profile-name-err" className="text-[11px] text-rose-700 font-semibold mt-1">
                  {fieldErrors.name}
                </p>
              )}
            </div>

            <div>
              <label htmlFor="profile-email" className="block font-bold text-gray-700 mb-1">Email Address (Read-only)</label>
              <input
                id="profile-email"
                type="email"
                disabled
                value={user?.email || ''}
                className="w-full p-2.5 bg-gray-50 border border-gray-200 rounded text-sk-muted font-medium"
              />
            </div>

            <div>
              <label htmlFor="profile-phone" className="block font-bold text-gray-700 mb-1">Mobile Number</label>
              <input
                id="profile-phone"
                type="tel"
                value={phone}
                onChange={(e) => {
                  setPhone(e.target.value);
                  if (fieldErrors.phone) setFieldErrors((p) => ({ ...p, phone: '' }));
                }}
                aria-invalid={Boolean(fieldErrors.phone)}
                aria-describedby={fieldErrors.phone ? 'profile-phone-err' : undefined}
                placeholder="10-digit mobile number"
                className={`w-full p-2.5 border rounded focus:outline-none ${
                  fieldErrors.phone ? 'border-rose-500' : 'border-gray-300 focus:border-sk-navy'
                }`}
              />
              {fieldErrors.phone && (
                <p id="profile-phone-err" className="text-[11px] text-rose-700 font-semibold mt-1">
                  {fieldErrors.phone}
                </p>
              )}
            </div>

            {user?.role === 'SELLER' && (
              <>
                <div>
                  <label htmlFor="profile-store-name" className="block font-bold text-gray-700 mb-1">Store / Brand Name</label>
                  <input
                    id="profile-store-name"
                    type="text"
                    value={storeName}
                    onChange={(e) => {
                      setStoreName(e.target.value);
                      if (fieldErrors.storeName) setFieldErrors((p) => ({ ...p, storeName: '' }));
                    }}
                    aria-invalid={Boolean(fieldErrors.storeName)}
                    aria-describedby={fieldErrors.storeName ? 'profile-store-err' : undefined}
                    className={`w-full p-2.5 border rounded focus:outline-none ${
                      fieldErrors.storeName ? 'border-rose-500' : 'border-gray-300 focus:border-sk-navy'
                    }`}
                  />
                  {fieldErrors.storeName && (
                    <p id="profile-store-err" className="text-[11px] text-rose-700 font-semibold mt-1">
                      {fieldErrors.storeName}
                    </p>
                  )}
                </div>
                <div>
                  <label htmlFor="profile-store-desc" className="block font-bold text-gray-700 mb-1">Store Description</label>
                  <textarea
                    id="profile-store-desc"
                    rows={2}
                    value={storeDesc}
                    onChange={(e) => setStoreDesc(e.target.value)}
                    className="w-full p-2.5 border border-gray-300 rounded focus:border-sk-navy focus:outline-none"
                  />
                </div>
              </>
            )}

            <div className="pt-2">
              <button
                type="submit"
                disabled={saving}
                className="bg-sk-navy hover:bg-sk-navy-dark text-white font-bold text-xs px-6 py-2.5 rounded-xs shadow-xs transition flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
              >
                <Save className="w-4 h-4" /> {saving ? 'Saving...' : 'Save Profile'}
              </button>
            </div>
          </form>
        </div>

        {/* Right: Saved Addresses List */}
        <div className="md:col-span-5 space-y-4">
          <div className="bg-white rounded-xs p-5 shadow-xs border border-gray-200 space-y-3">
            <h3 className="font-bold text-xs text-sk-muted uppercase tracking-wider flex items-center gap-1.5">
              <MapPin className="w-4 h-4 text-sk-navy" /> Saved Addresses ({addresses.length})
            </h3>

            <div className="space-y-3 text-xs">
              {addresses.length === 0 ? (
                <p className="text-sk-muted py-4 text-center">No saved addresses yet.</p>
              ) : (
                addresses.map((addr) => (
                  <div key={addr.id} className="p-3 border border-gray-200 rounded-xs space-y-1 relative">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-gray-900">{addr.fullName}</span>
                      <span className="text-[10px] bg-gray-100 text-gray-700 px-1.5 py-0.5 rounded font-semibold">
                        {addr.addressType}
                      </span>
                    </div>
                    <p className="text-gray-600">
                      {addr.streetAddress}, {addr.city}, {addr.state} - {addr.pincode}
                    </p>
                    <p className="text-sk-muted">Phone: {addr.phone}</p>

                    <div className="pt-2 flex justify-end">
                      <button
                        type="button"
                        onClick={() => setDeleteAddressId(addr.id)}
                        className="text-red-700 hover:text-red-800 text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" /> Remove
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </div>

      <ConfirmModal
        isOpen={Boolean(deleteAddressId)}
        title="Delete Saved Address"
        message="Are you sure you want to remove this shipping address from your account?"
        confirmLabel="Delete Address"
        variant="danger"
        onConfirm={handleConfirmDeleteAddress}
        onCancel={() => setDeleteAddressId(null)}
      />
    </div>
  );
}
