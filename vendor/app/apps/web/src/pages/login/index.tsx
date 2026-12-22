import { Button, Input } from '@nextui-org/react';
import { setAuthCode } from '@web/utils/auth';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';

const LoginPage = () => {
  const [codeValue, setCodeValue] = useState('');
  const navigate = useNavigate();

  const handleSubmit = () => {
    const value = codeValue.trim();
    if (!value) return;
    setAuthCode(value);
    navigate('/');
  };

  return (
    <div className="w2r-login-page">
      <div className="w2r-login-brand">
        <span className="w2r-login-mark">W</span>
        <div><strong>WeChat2RSS</strong><small>公众号订阅服务</small></div>
      </div>
      <div className="w2r-login-heading">
        <span>SECURE ACCESS</span>
        <h2>欢迎回来</h2>
        <p>此服务启用了访问验证，请输入管理员提供的访问密码。</p>
      </div>
      <form className="w2r-login-form" onSubmit={(event) => { event.preventDefault(); handleSubmit(); }}>
        <Input
          value={codeValue}
          onValueChange={setCodeValue}
          label="访问密码"
          placeholder="请输入访问密码"
          type="password"
          variant="bordered"
          autoComplete="current-password"
          isRequired
        />
        <Button color="primary" type="submit" isDisabled={!codeValue.trim()} className="w2r-login-submit">
          进入管理面板
        </Button>
      </form>
      <div className="w2r-login-footer">仅限授权用户访问 · WeChat2RSS</div>
    </div>
  );
};

export default LoginPage;
