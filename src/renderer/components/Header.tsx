import React from 'react';
import { useTranslation } from '../../i18n/I18nProvider';

const Header: React.FC = () => {
  const { t } = useTranslation();
  return (
    <div className="header">
      <h1>{t('appTitle')}</h1>
      <p>{t('appSubtitle')}</p>
    </div>
  );
};

export default Header;
