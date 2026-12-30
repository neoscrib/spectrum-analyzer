import {DevelopmentAppAccess} from "./DevelopmentAppAccess";
import {ProductionAppAccess} from "./ProductionAppAccess";

interface IAppAccessProps {
  canUpdate: boolean;
}

export const AppAccess: React.FC<IAppAccessProps> = ({canUpdate}) => {
  return import.meta.env.DEV ? (
    <DevelopmentAppAccess />
  ) : (
    <ProductionAppAccess canUpdate={canUpdate} />
  );
};
