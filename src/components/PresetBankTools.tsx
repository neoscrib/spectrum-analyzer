import {required} from "../required.ts";
import {useState} from "react";
import {
  starterLibrary,
  validateLibrary,
  type PresetLibrary,
  type PresetBank
} from "../presets/model";

interface IPresetBankToolsProps {
  library: PresetLibrary;
  setLibrary: React.Dispatch<React.SetStateAction<PresetLibrary>>;
  setBankId: React.Dispatch<React.SetStateAction<string>>;
  setError: React.Dispatch<React.SetStateAction<string>>;
  scan: boolean;
  bank: PresetBank;
  pending: boolean;
}

export const PresetBankTools: React.FC<IPresetBankToolsProps> = ({
  library,
  setLibrary,
  setBankId,
  setError,
  scan,
  bank,
  pending
}) => {
  const [newBank, setNewBank] = useState("");

  return (
    <div className="preset-bank-tools">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!newBank.trim()) {
            return;
          }
          try {
            const bank = {
              id: crypto.randomUUID(),
              name: newBank.trim(),
              presets: []
            };
            const next = {...library, banks: [...library.banks, bank]};
            validateLibrary(next);
            setLibrary(next);
            setBankId(bank.id);
            setNewBank("");
          } catch (e) {
            setError(String(e));
          }
        }}
      >
        <input
          aria-label="New bank name"
          maxLength={100}
          placeholder="New custom bank name"
          value={newBank}
          onChange={(e) => setNewBank(e.target.value)}
          required
          disabled={scan}
        />
        <button disabled={scan}>Create bank</button>
      </form>
      {bank.source && (
        <a
          href={bank.source.startsWith("https://") ? bank.source : undefined}
          target="_blank"
          rel="noreferrer"
        >
          Channel reference ↗
        </a>
      )}
      <button
        disabled={scan || pending}
        onClick={() => {
          const original = starterLibrary().banks.find((b) => b.id === bank.id);
          if (original) {
            setLibrary({
              ...library,
              banks: library.banks.map((b) => (b.id === bank.id ? original : b))
            });
          } else if (library.banks.length > 1) {
            setLibrary({
              ...library,
              banks: library.banks.filter((b) => b.id !== bank.id)
            });
            setBankId(
              required(library.banks[0]).id === bank.id
                ? required(library.banks[1]).id
                : required(library.banks[0]).id
            );
          }
        }}
      >
        {starterLibrary().banks.some((b) => b.id === bank.id)
          ? "Reset this bank"
          : "Delete bank"}
      </button>
    </div>
  );
};
