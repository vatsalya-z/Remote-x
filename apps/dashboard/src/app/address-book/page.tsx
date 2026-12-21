export default function CustomerAddressBookPage() {
  return (
    <div className="max-w-4xl space-y-3">
      <h1 className="text-2xl font-bold">Address Book</h1>
      <p className="text-sm text-slate-600">
        Search saved devices, edit nicknames, and monitor live Redis presence via{' '}
        <code>/api/v1/address-book</code>.
      </p>
    </div>
  );
}
